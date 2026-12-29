import { inject, Injectable } from "@angular/core";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { SendAccessToken } from "@bitwarden/common/auth/send-access";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";

/** Reserved custom field that carries the authenticator key (base64url) in a shared item. */
export const SEND_AUTHENTICATOR_FIELD = "__vw_authenticator_v1";

const VERSION = 1;

/** The current code of a shared authenticator, by the server's clock. */
export interface SendAuthenticatorCode {
  code: string;
  /** Seconds each code is valid */
  period: number;
  /** Seconds until this code expires */
  remaining: number;
}

/** Shares authenticator codes through an Item Send without giving away the authenticator secret. */
@Injectable({ providedIn: "root" })
export class SendAuthenticatorService {
  private readonly apiService = inject(ApiService);

  /**
   * Replaces the authenticator secret of an item copy with a random key, and hands the secret,
   * encrypted with that key, to the server. The Item Send created next for this item takes it over.
   * A login without an authenticator is reported too, because the server can't always tell.
   *
   * @param item The copy that will be shared. It is changed in place.
   */
  async handOver(item: CipherView, userId: UserId): Promise<void> {
    item.fields = item.fields.filter((field) => field.name !== SEND_AUTHENTICATOR_FIELD);

    if (item.type !== CipherType.Login) {
      return;
    }
    const secret = item.login.totp;
    if (!secret) {
      await this.postPending(item.id, null, null, userId);
      return;
    }
    item.login.totp = undefined;

    const key = crypto.getRandomValues(new Uint8Array(32));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
    const ciphertext = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: Utils.fromUtf8ToArray(
          `vw-send-authenticator-v${VERSION}|${item.id.toLowerCase()}`,
        ),
      },
      cryptoKey,
      Utils.fromUtf8ToArray(secret),
    );

    await this.postPending(
      item.id,
      Utils.fromBufferToB64(iv),
      Utils.fromBufferToB64(new Uint8Array(ciphertext)),
      userId,
    );

    const field = new FieldView();
    field.name = SEND_AUTHENTICATOR_FIELD;
    field.type = FieldType.Hidden;
    field.value = Utils.fromBufferToUrlB64(key.buffer);
    item.fields.push(field);
  }

  /** Swaps the short-lived access token of an opened Send for one that only works for {@link getCode}. */
  async openSession(accessToken: SendAccessToken): Promise<string> {
    const response = await this.post(
      "/sends/access/authenticator/session",
      null,
      accessToken.token,
    );
    return response.token;
  }

  async getCode(sessionToken: string, key: string): Promise<SendAuthenticatorCode> {
    return await this.post("/sends/access/authenticator", { key }, sessionToken);
  }

  private postPending(
    itemId: string,
    iv: string | null,
    ciphertext: string | null,
    userId: UserId,
  ): Promise<void> {
    return this.apiService.send(
      "POST",
      "/sends/authenticator",
      { itemId, version: VERSION, iv, ciphertext },
      userId,
      false,
    );
  }

  private post(path: string, body: unknown, token: string): Promise<any> {
    return this.apiService.send("POST", path, body, false, true, null, (headers) =>
      headers.set("Authorization", "Bearer " + token),
    );
  }
}
