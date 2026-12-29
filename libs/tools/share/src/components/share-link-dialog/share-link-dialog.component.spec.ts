import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DIALOG_DATA, DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { ShareLinkDialogComponent, ShareLinkDialogData } from "./share-link-dialog.component";

const data: ShareLinkDialogData = {
  link: "https://vault.example.com/#/send/access-id/key",
  emails: ["a@example.com", "b@example.com"],
  availableFor: "7 days",
};

describe("ShareLinkDialogComponent", () => {
  let fixture: ComponentFixture<ShareLinkDialogComponent>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let toastService: MockProxy<ToastService>;

  const element = <T extends HTMLElement>(id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(`#share-link-dialog_${id}`)!;

  beforeEach(async () => {
    platformUtilsService = mock<PlatformUtilsService>();
    toastService = mock<ToastService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].filter(Boolean).join(" "));

    await TestBed.configureTestingModule({
      imports: [ShareLinkDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: mock<DialogRef>({ isDrawer: false }) },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ToastService, useValue: toastService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ShareLinkDialogComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  it("shows the whole link in a read-only field with a label", () => {
    const field = element<HTMLTextAreaElement>("textarea_link");

    expect(field.value).toBe(data.link);
    expect(field.readOnly).toBe(true);
    expect(field.labels?.[0]?.textContent).toContain("sendLink");
  });

  it("says who can open the link, for how long, and that they get no email", () => {
    const text = fixture.nativeElement.textContent;

    expect(text).toContain("sendCreatedDescriptionEmail 7 days");
    expect(text).toContain("shareLinkNotEmailed");
    expect(element("text_recipients").textContent).toContain("a@example.com, b@example.com");
  });

  it.each([
    [true, "success", "linkCopiedToClipboard"],
    [false, "error", "linkSavedCopyFailed"],
  ])("reports whether copying worked: %s", (copied, variant, message) => {
    const button = element<HTMLButtonElement>("button_copy-link");
    platformUtilsService.copyToClipboard.mockReturnValue(copied);

    button.click();

    expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(data.link);
    expect(toastService.showToast).toHaveBeenCalledWith({ variant, message });
    expect(document.activeElement).toBe(button);
  });
});
