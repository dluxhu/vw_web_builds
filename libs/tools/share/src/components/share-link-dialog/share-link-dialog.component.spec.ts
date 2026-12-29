import { LiveAnnouncer } from "@angular/cdk/a11y";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";

import { ShareLinkDialogComponent, ShareLinkDialogData } from "./share-link-dialog.component";

const data: ShareLinkDialogData = {
  link: "https://vault.example.com/#/send/access-id/key",
  emails: ["a@example.com", "b@example.com"],
  availableFor: "7 days",
  oneTimeShare: false,
  copied: true,
};

describe("ShareLinkDialogComponent", () => {
  let fixture: ComponentFixture<ShareLinkDialogComponent>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let liveAnnouncer: MockProxy<LiveAnnouncer>;

  const element = <T extends HTMLElement>(id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(`#share-link-dialog_${id}`)!;

  async function open(dialogData = data) {
    platformUtilsService = mock<PlatformUtilsService>();
    liveAnnouncer = mock<LiveAnnouncer>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].filter(Boolean).join(" "));

    await TestBed.configureTestingModule({
      imports: [ShareLinkDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: dialogData },
        { provide: DialogRef, useValue: mock<DialogRef>({ isDrawer: false }) },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: I18nService, useValue: i18nService },
        { provide: LiveAnnouncer, useValue: liveAnnouncer },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ShareLinkDialogComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  }

  it("shows the whole link in a read-only field with a label", async () => {
    await open();
    const field = element<HTMLTextAreaElement>("textarea_link");

    expect(field.value).toBe(data.link);
    expect(field.readOnly).toBe(true);
    expect(field.labels?.[0]?.textContent).toContain("sendLink");
  });

  it("says who can open the link, for how long, and that they get no email", async () => {
    await open();
    const text = fixture.nativeElement.textContent;

    expect(text).toContain("sendCreatedDescriptionEmail 7 days");
    expect(text).toContain("shareLinkNotEmailed");
    expect(element("text_recipients").textContent).toContain("a@example.com, b@example.com");
  });

  it.each([true, false])("says that a link opens only once: %s", async (oneTimeShare) => {
    await open({ ...data, oneTimeShare });

    expect(fixture.nativeElement.textContent.includes("shareLinkOpensOnce")).toBe(oneTimeShare);
  });

  it.each([
    [true, "linkSavedAndCopied"],
    [false, ""],
  ])("only says that the link was copied if it was: %s", async (copied, status) => {
    await open({ ...data, copied });

    expect(element("text_status").textContent?.trim()).toBe(status);
    expect(liveAnnouncer.announce.mock.calls).toEqual(copied ? [[status]] : []);
  });

  it.each([
    [true, "linkCopiedToClipboard"],
    [false, "linkSavedCopyFailed"],
  ])("reports whether the button copied the link: %s", async (copied, status) => {
    await open({ ...data, copied: false });
    const button = element<HTMLButtonElement>("button_copy-link");
    platformUtilsService.copyToClipboard.mockReturnValue(copied);

    button.click();
    fixture.detectChanges();

    expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(data.link);
    expect(element("text_status").textContent?.trim()).toBe(status);
    expect(liveAnnouncer.announce).toHaveBeenCalledWith(status);
    expect(document.activeElement).toBe(button);
  });
});
