import { webcrypto } from "node:crypto";

import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { SendAccessToken } from "@bitwarden/common/auth/send-access";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";

import { SendAuthenticatorService } from "./send-authenticator.service";

const FIELD = "__vw_authenticator_v1";
const ITEM_ID = "0F8FAD5B-D9CB-469F-A165-70867728950E";
const USER_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7" as UserId;

function field(name: string, value: string): FieldView {
  return Object.assign(new FieldView(), { name, value, type: FieldType.Text });
}

function item(totp?: string, fields: FieldView[] = []): CipherView {
  const view = Object.assign(new CipherView(), { id: ITEM_ID, type: CipherType.Login, fields });
  view.login.totp = totp;
  return view;
}

describe("SendAuthenticatorService", () => {
  let apiService: MockProxy<ApiService>;
  let service: SendAuthenticatorService;

  beforeAll(() => {
    // jsdom has no crypto.subtle
    Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
  });

  beforeEach(() => {
    apiService = mock<ApiService>();
    TestBed.configureTestingModule({
      providers: [SendAuthenticatorService, { provide: ApiService, useValue: apiService }],
    });
    service = TestBed.inject(SendAuthenticatorService);
  });

  describe("handOver", () => {
    it.each(["JBSWY3DPEHPK3PXP", "otpauth://totp/é?secret=JBSWY3DPEHPK3PXP", "steam://ABCDEFGH"])(
      "hands over %s encrypted with the key it leaves in the item",
      async (secret) => {
        const view = item(secret, [field("own", "value")]);

        await service.handOver(view, USER_ID);

        expect(apiService.send).toHaveBeenCalledTimes(1);
        const [method, path, body, userId, hasResponse] = apiService.send.mock.calls[0];
        expect([method, path, userId, hasResponse]).toEqual([
          "POST",
          "/sends/authenticator",
          USER_ID,
          false,
        ]);
        expect(Object.keys(body).sort()).toEqual(["ciphertext", "itemId", "iv", "version"]);
        expect(body.itemId).toBe(ITEM_ID);
        expect(body.version).toBe(1);

        expect(view.login.totp).toBeUndefined();
        expect(view.fields.map((f) => f.name)).toEqual(["own", FIELD]);
        expect(view.fields[1].type).toBe(FieldType.Hidden);
        const key = view.fields[1].value!;
        expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(JSON.stringify(view)).not.toContain(secret);
        expect(JSON.stringify(body)).not.toContain(key);

        const iv = Buffer.from(body.iv, "base64");
        expect(iv).toHaveLength(12);
        const plaintext = await webcrypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv,
            additionalData: Buffer.from(
              "vw-send-authenticator-v1|0f8fad5b-d9cb-469f-a165-70867728950e",
            ),
          },
          await webcrypto.subtle.importKey("raw", Buffer.from(key, "base64url"), "AES-GCM", false, [
            "decrypt",
          ]),
          Buffer.from(body.ciphertext, "base64"),
        );
        expect(Buffer.from(plaintext).toString("utf8")).toBe(secret);
      },
    );

    it("uses a new key and IV each time", async () => {
      const [first, second] = [item("JBSWY3DPEHPK3PXP"), item("JBSWY3DPEHPK3PXP")];

      await service.handOver(first, USER_ID);
      await service.handOver(second, USER_ID);

      expect(first.fields[0].value).not.toBe(second.fields[0].value);
      const [firstBody, secondBody] = apiService.send.mock.calls.map((call) => call[2]);
      expect(firstBody.iv).not.toBe(secondBody.iv);
    });

    it.each([undefined, ""])("reports a login without an authenticator (%p)", async (totp) => {
      const view = item(totp, [field(FIELD, "own"), field("other", "value")]);

      await service.handOver(view, USER_ID);

      expect(view.fields.map((f) => f.name)).toEqual(["other"]);
      expect(apiService.send.mock.calls).toEqual([
        [
          "POST",
          "/sends/authenticator",
          { itemId: ITEM_ID, version: 1, iv: null, ciphertext: null },
          USER_ID,
          false,
        ],
      ]);
    });

    it("sends nothing for other kinds of items, but drops the reserved field", async () => {
      const view = item(undefined, [field(FIELD, "own")]);
      view.type = CipherType.SecureNote;

      await service.handOver(view, USER_ID);

      expect(view.fields).toEqual([]);
      expect(apiService.send).not.toHaveBeenCalled();
    });

    it("replaces an own field with the reserved name", async () => {
      const view = item("JBSWY3DPEHPK3PXP", [field(FIELD, "own")]);

      await service.handOver(view, USER_ID);

      expect(view.fields).toHaveLength(1);
      expect(view.fields[0].value).not.toBe("own");
    });
  });

  it("swaps the access token and gets codes without the signed-in user's token", async () => {
    apiService.send.mockResolvedValueOnce({ token: "session", expiresIn: 3600 });
    const code = { code: "123456", period: 30, remaining: 12 };
    apiService.send.mockResolvedValueOnce(code);

    expect(await service.openSession(new SendAccessToken("access", 0))).toBe("session");
    expect(await service.getCode("session", "key")).toEqual(code);

    const calls = apiService.send.mock.calls;
    expect(calls.map((call) => call.slice(0, 6))).toEqual([
      ["POST", "/sends/access/authenticator/session", null, false, true, null],
      ["POST", "/sends/access/authenticator", { key: "key" }, false, true, null],
    ]);
    const authorization = calls.map((call) => {
      const headers = new Map<string, string>();
      call[6]!(headers as unknown as Headers);
      return headers.get("Authorization");
    });
    expect(authorization).toEqual(["Bearer access", "Bearer session"]);
  });
});
