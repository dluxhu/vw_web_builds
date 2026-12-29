import { webcrypto } from "node:crypto";

import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { OrganizationId, CipherId } from "@bitwarden/common/types/guid";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";

import { ShareLinkService } from "./share-link.service";

const organizationId = "org-1" as OrganizationId;

function cipher(overrides: Partial<CipherView> = {}): CipherView {
  return Object.assign(new CipherView(), {
    id: "cipher-1",
    name: "Item",
    type: CipherType.Login,
    collectionIds: [],
    ...overrides,
  });
}

describe("ShareLinkService", () => {
  let organizationService: MockProxy<OrganizationService>;
  let revealedCipherService: MockProxy<RevealedCipherService>;
  let apiService: MockProxy<ApiService>;
  let sendApiService: MockProxy<SendApiService>;
  let service: ShareLinkService;

  beforeEach(() => {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);

    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(true));

    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));

    organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(of([]));

    const policyService = mock<PolicyService>();
    policyService.policiesByType$.mockReturnValue(of([]));

    const collectionService = mock<CollectionService>();
    collectionService.decryptedCollections$.mockReturnValue(of([]));

    revealedCipherService = mock<RevealedCipherService>();
    revealedCipherService.revealed$.mockReturnValue(of(new Map()));

    const environmentService = mock<EnvironmentService>();
    environmentService.environment$ = of({
      getSendUrl: () => "https://vault/#/send/",
    } as Environment);

    apiService = mock<ApiService>();
    sendApiService = mock<SendApiService>();

    TestBed.configureTestingModule({
      providers: [
        ShareLinkService,
        { provide: AccountService, useValue: accountService },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: CollectionService, useValue: collectionService },
        { provide: ConfigService, useValue: configService },
        { provide: ApiService, useValue: apiService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: OrganizationService, useValue: organizationService },
        { provide: PolicyService, useValue: policyService },
        { provide: SendApiService, useValue: sendApiService },
        { provide: RevealedCipherService, useValue: revealedCipherService },
        { provide: SendService, useValue: mock<SendService>() },
        { provide: FolderService, useValue: mock<FolderService>() },
      ],
    });

    service = TestBed.inject(ShareLinkService);
  });

  describe("createShareLink", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    let login: CipherView;
    let shared: SendView | undefined;

    beforeAll(() => {
      // jsdom has no crypto.subtle
      Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
    });

    beforeEach(() => {
      login = cipher({ creationDate: new Date(0), revisionDate: new Date(0) });
      login.login.password = "password";
      login.login.totp = secret;
      login.fields = [
        Object.assign(new FieldView(), {
          name: "__vw_authenticator_v1",
          value: "own",
          type: FieldType.Text,
        }),
      ];
      shared = undefined;
      sendApiService.mutateSend.mockImplementation(async (view) => {
        shared = view;
        return { id: "send-1", accessId: "access-1", key: "a+/=" } as any;
      });
    });

    it("hands the authenticator over before it creates the link, without the secret in the copy", async () => {
      apiService.send.mockImplementation(async () => {
        expect(sendApiService.mutateSend).not.toHaveBeenCalled();
      });

      const link = await service.createShareLink(login, ["a@example.com"], 1, false);

      expect(link).toBe("https://vault/#/send/access-1/a-_");
      expect(apiService.send).toHaveBeenCalledTimes(1);
      expect(apiService.send.mock.calls[0][1]).toBe("/sends/authenticator");
      const copy = shared!.data.data!;
      expect(copy.login.password).toBe("password");
      expect(copy.login.totp).toBeUndefined();
      expect(copy.fields).toHaveLength(1);
      expect(copy.fields[0]).toMatchObject({
        name: "__vw_authenticator_v1",
        type: FieldType.Hidden,
        value: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      });
      expect(JSON.stringify(shared)).not.toContain(secret);

      // The vault item itself stays as it was
      expect(login.login.totp).toBe(secret);
      expect(login.fields[0].value).toBe("own");
    });

    it.each([secret, undefined])("creates no link when the hand-over fails (totp %p)", async (totp) => {
      login.login.totp = totp;
      apiService.send.mockRejectedValue(new Error("refused"));

      await expect(service.createShareLink(login, ["a@example.com"], 1, false)).rejects.toThrow(
        "refused",
      );

      expect(sendApiService.mutateSend).not.toHaveBeenCalled();
    });

    it("shares a login without an authenticator without a key", async () => {
      login.login.totp = undefined;

      await service.createShareLink(login, ["a@example.com"], 1, false);

      expect(apiService.send.mock.calls[0][2]).toMatchObject({ iv: null, ciphertext: null });
      expect(shared!.data.data!.fields).toEqual([]);
    });
  });

  describe("cipherCanBeShared$", () => {
    it("allows an ordinary item", async () => {
      expect(await firstValueFrom(service.cipherCanBeShared$(cipher()))).toBe(true);
    });

    it("refuses a restricted item, which is read-only", async () => {
      expect(await firstValueFrom(service.cipherCanBeShared$(cipher({ partial: true })))).toBe(
        false,
      );
    });

    it("refuses a restricted item even where the user can edit every organization item", async () => {
      organizationService.organizations$.mockReturnValue(
        of([{ id: organizationId, canEditAllCiphers: true } as Organization]),
      );

      expect(
        await firstValueFrom(service.cipherCanBeShared$(cipher({ organizationId, partial: true }))),
      ).toBe(false);
    });

    it("refuses a restricted item while its full view is revealed", async () => {
      const revealedView = cipher();
      revealedCipherService.revealed$.mockReturnValue(
        of(new Map([[revealedView.id as CipherId, revealedView]])),
      );

      expect(await firstValueFrom(service.cipherCanBeShared$(revealedView))).toBe(false);
    });
  });
});
