import { LiveAnnouncer } from "@angular/cdk/a11y";
import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  ButtonModule,
  DIALOG_DATA,
  DialogModule,
  FormFieldModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export interface ShareLinkDialogData {
  /** Contains the key of the shared item, so it must not be logged or stored. */
  link: string;
  emails: string[];
  /** How long the link works, as text, such as "7 days". */
  availableFor: string;
  /** Whether the link stops working after the first opening, whoever opens it. */
  oneTimeShare: boolean;
  /** Whether the link is in the clipboard already. */
  copied: boolean;
}

/** Shows a new share link, which the user has to send to the recipients. */
@Component({
  selector: "app-share-link-dialog",
  templateUrl: "share-link-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, FormFieldModule, TypographyModule, I18nPipe],
})
export class ShareLinkDialogComponent {
  private readonly i18nService = inject(I18nService);
  private readonly liveAnnouncer = inject(LiveAnnouncer);
  private readonly platformUtilsService = inject(PlatformUtilsService);

  protected readonly data = inject<ShareLinkDialogData>(DIALOG_DATA);
  protected readonly status = signal("");

  constructor() {
    if (this.data.copied) {
      this.report("linkSavedAndCopied");
    }
  }

  protected copyLink(event: Event): void {
    const copied = this.platformUtilsService.copyToClipboard(this.data.link);
    // Copying moves the focus out of the dialog
    (event.currentTarget as HTMLElement).focus();
    this.report(copied ? "linkCopiedToClipboard" : "linkSavedCopyFailed");
  }

  private report(status: string): void {
    this.status.set(status);
    void this.liveAnnouncer.announce(this.i18nService.t(status));
  }
}
