import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { SendAccessToken } from "@bitwarden/common/auth/send-access";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ToastService } from "@bitwarden/components";
import { SendAuthenticatorCode, SendAuthenticatorService } from "@bitwarden/send-ui";

import { SendAccessAuthenticatorComponent } from "./send-access-authenticator.component";

const DOTS = "••••••••";
const code = (value: string, remaining = 30): SendAuthenticatorCode => ({
  code: value,
  period: 30,
  remaining,
});

describe("SendAccessAuthenticatorComponent", () => {
  let fixture: ComponentFixture<SendAccessAuthenticatorComponent>;
  let service: MockProxy<SendAuthenticatorService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  const accessToken = new SendAccessToken("access", 0);

  beforeEach(async () => {
    jest.useFakeTimers();
    service = mock<SendAuthenticatorService>();
    service.openSession.mockResolvedValue("session");
    platformUtilsService = mock<PlatformUtilsService>();

    await TestBed.configureTestingModule({
      imports: [SendAccessAuthenticatorComponent],
      providers: [
        { provide: SendAuthenticatorService, useValue: service },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: I18nService, useValue: mock<I18nService>({ t: (key: string) => key }) },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SendAccessAuthenticatorComponent);
    fixture.componentRef.setInput("accessToken", accessToken);
    fixture.componentRef.setInput("authenticatorKey", "key");
  });

  afterEach(() => {
    fixture.destroy();
    jest.useRealTimers();
  });

  const find = <T extends HTMLElement>(id: string): T | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const input = () => find<HTMLInputElement>("send-authenticator-code")!;
  const toggle = () => find<HTMLButtonElement>("toggle-send-authenticator")!;
  const errorText = () => find("send-authenticator-error")?.textContent?.trim();

  async function wait(seconds: number) {
    await jest.advanceTimersByTimeAsync(seconds * 1000);
    fixture.detectChanges();
  }

  async function click() {
    toggle().click();
    // Angular renders after a click, before any answer from the server
    fixture.detectChanges();
    await wait(0);
  }

  function expectHidden() {
    expect(input().value).toBe(DOTS);
    expect(input().type).toBe("password");
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(find("send-authenticator-remaining")).toBeNull();
    expect(find("copy-send-authenticator")).toBeNull();
  }

  it("opens the session at once, but asks for no code before the click", async () => {
    await wait(0);
    await wait(300);

    expect(service.openSession).toHaveBeenCalledTimes(1);
    expect(service.openSession).toHaveBeenCalledWith(accessToken);
    expect(service.getCode).not.toHaveBeenCalled();
    expectHidden();
    expect(fixture.nativeElement.querySelector("label").getAttribute("for")).toBe(input().id);
  });

  it("shows the code, the countdown and the copy button after the click", async () => {
    service.getCode.mockResolvedValue(code("123456", 12));
    await wait(0);
    await click();

    expect(service.getCode).toHaveBeenCalledWith("session", "key");
    expect(input().value).toBe("123 456");
    expect(input().type).toBe("text");
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(find("send-authenticator-remaining")!.textContent).toBe("12");

    find("copy-send-authenticator")!.click();
    expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith("123456");

    await wait(5);
    expect(find("send-authenticator-remaining")!.textContent).toBe("7");
    expect(service.getCode).toHaveBeenCalledTimes(1);
  });

  it("asks for the next code at expiry, then hides and stops after 2 minutes", async () => {
    service.getCode.mockResolvedValueOnce(code("111111", 5));
    for (const next of ["222222", "333333", "444444", "555555"]) {
      service.getCode.mockResolvedValueOnce(code(next));
    }
    await wait(0);
    await click();
    expect(input().value).toBe("111 111");

    for (const [seconds, shown, calls] of [
      [4, "111 111", 1],
      [2, "222 222", 2],
      [30, "333 333", 3],
      [30, "444 444", 4],
      [30, "555 555", 5],
      [22, "555 555", 5],
    ] as const) {
      await wait(seconds);
      expect(input().value).toBe(shown);
      expect(service.getCode).toHaveBeenCalledTimes(calls);
    }

    await wait(3);
    expectHidden();
    await wait(600);
    expect(service.getCode).toHaveBeenCalledTimes(5);
    expect(service.openSession).toHaveBeenCalledTimes(1);
    expect(errorText()).toBeUndefined();

    service.getCode.mockResolvedValueOnce(code("666666"));
    await click();
    expect(input().value).toBe("666 666");
  });

  it("hides on a click while shown and stops asking", async () => {
    service.getCode.mockResolvedValue(code("123456", 5));
    await wait(0);
    await click();
    await click();

    expectHidden();
    await wait(300);
    expect(service.getCode).toHaveBeenCalledTimes(1);
  });

  it("ignores a code that arrives after it was hidden", async () => {
    let answer: (value: SendAuthenticatorCode) => void;
    service.getCode.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await wait(0);
    await click();
    expect(input().value).toBe(DOTS);
    await click();
    answer!(code("123456"));
    await wait(1);

    expectHidden();
  });

  it("hides after 2 minutes even when the answer never comes", async () => {
    service.getCode.mockReturnValue(new Promise(() => {}));
    await wait(0);
    await click();
    expect(toggle().getAttribute("aria-pressed")).toBe("true");

    await wait(121);
    expectHidden();
  });

  it("stops asking when the page is left", async () => {
    service.getCode.mockResolvedValue(code("123456", 5));
    await wait(0);
    await click();
    fixture.destroy();
    await jest.advanceTimersByTimeAsync(300_000);

    expect(service.getCode).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ErrorResponse(null, 401), "sendAuthenticatorConfirmEmailAgain"],
    [new ErrorResponse(null, 404), "sendAccessUnavailable"],
    [new ErrorResponse(null, 429), "sendAuthenticatorTooManyRequests"],
    [new ErrorResponse(null, 400), "unexpectedErrorSend"],
    [new Error("offline"), "unexpectedErrorSend"],
  ])("hides the shown code and explains when the refresh fails (%#)", async (error, text) => {
    service.getCode.mockResolvedValueOnce(code("123456", 5));
    service.getCode.mockRejectedValueOnce(error);
    await wait(0);
    await click();
    await wait(6);

    expectHidden();
    expect(errorText()).toBe(text);
    expect(find("send-authenticator-error")!.getAttribute("role")).toBe("alert");
    expect(input().getAttribute("aria-describedby")).toBe(find("send-authenticator-error")!.id);
    await wait(300);
    expect(service.getCode).toHaveBeenCalledTimes(2);

    service.getCode.mockResolvedValueOnce(code("654321"));
    await click();
    expect(errorText()).toBeUndefined();
    expect(input().value).toBe("654 321");
  });

  it("tries the session again on the click when the first try failed", async () => {
    service.openSession.mockRejectedValueOnce(new Error("offline"));
    service.getCode.mockResolvedValue(code("123456"));
    await wait(0);
    expect(errorText()).toBeUndefined();
    await click();

    expect(service.openSession).toHaveBeenCalledTimes(2);
    expect(input().value).toBe("123 456");
  });

  it("explains on the click when there is no session", async () => {
    service.openSession.mockRejectedValue(new ErrorResponse(null, 404));
    await wait(0);
    await click();

    expectHidden();
    expect(errorText()).toBe("sendAccessUnavailable");
    expect(service.getCode).not.toHaveBeenCalled();
  });
});
