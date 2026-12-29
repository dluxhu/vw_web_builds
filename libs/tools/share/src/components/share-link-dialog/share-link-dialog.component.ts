import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  ButtonModule,
  DIALOG_DATA,
  DialogModule,
  FormFieldModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export interface ShareLinkDialogData {
  /** Contains the key of the shared item, so it must not be logged or stored. */
  link: string;
  emails: string[];
  /** How long the link works, as text, such as "7 days". */
  availableFor: string;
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
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly toastService = inject(ToastService);

  protected readonly data = inject<ShareLinkDialogData>(DIALOG_DATA);

  protected copyLink(event: Event): void {
    const copied = this.platformUtilsService.copyToClipboard(this.data.link);
    // Copying moves the focus out of the dialog
    (event.currentTarget as HTMLElement).focus();
    this.toastService.showToast({
      variant: copied ? "success" : "error",
      message: this.i18nService.t(copied ? "linkCopiedToClipboard" : "linkSavedCopyFailed"),
    });
  }
}
