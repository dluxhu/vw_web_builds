import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnDestroy,
  OnInit,
  signal,
} from "@angular/core";
import {
  defer,
  distinctUntilChanged,
  filter,
  map,
  Observable,
  repeat,
  Subscription,
  switchMap,
  takeUntil,
  takeWhile,
  timer,
} from "rxjs";

import { SendAccessToken } from "@bitwarden/common/auth/send-access";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { SendAuthenticatorCode, SendAuthenticatorService } from "@bitwarden/send-ui";

import { SharedModule } from "../../../shared";

/** How long codes are shown after a click */
const VISIBLE_MS = 2 * 60 * 1000;
const TICK_MS = 250;

/**
 * The authenticator of a login shared through a Send. The server calculates the codes, so the
 * authenticator secret never reaches this page.
 */
@Component({
  selector: "app-send-access-authenticator",
  templateUrl: "send-access-authenticator.component.html",
  imports: [SharedModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "tw-block tw-mt-4 bit-compact:tw-mt-3 first:tw-mt-0" },
})
export class SendAccessAuthenticatorComponent implements OnInit, OnDestroy {
  private readonly sendAuthenticatorService = inject(SendAuthenticatorService);

  readonly accessToken = input.required<SendAccessToken>();
  readonly authenticatorKey = input.required<string>();

  protected readonly revealed = signal(false);
  protected readonly code = signal<SendAuthenticatorCode | null>(null);
  protected readonly errorKey = signal<string | null>(null);

  private session?: Promise<string>;
  private codes?: Subscription;

  ngOnInit() {
    // The access token expires soon, so don't wait for the first click. A click reports the error.
    this.openSession().catch(() => {});
  }

  ngOnDestroy() {
    this.codes?.unsubscribe();
  }

  protected toggle(visible: boolean) {
    this.hide();
    this.errorKey.set(null);
    if (!visible) {
      return;
    }
    this.revealed.set(true);
    this.codes = this.codes$().subscribe({
      next: (code) => this.code.set(code),
      error: (e: unknown) => {
        this.hide();
        this.errorKey.set(toErrorKey(e));
      },
      complete: () => this.hide(),
    });
  }

  protected format(code: string): string {
    const half = Math.floor(code.length / 2);
    return code.substring(0, half) + " " + code.substring(half);
  }

  private hide() {
    this.codes?.unsubscribe();
    this.code.set(null);
    this.revealed.set(false);
  }

  /** Emits the current code each second and asks for the next one when it expires. */
  private codes$(): Observable<SendAuthenticatorCode> {
    const hideAt = Date.now() + VISIBLE_MS;
    return defer(async () =>
      this.sendAuthenticatorService.getCode(await this.openSession(), this.authenticatorKey()),
    ).pipe(
      switchMap((code) => {
        // Only the time between two readings of this clock is used, so it may be wrong.
        const expiresAt = Date.now() + Math.max(1, code.remaining) * 1000;
        return timer(0, TICK_MS).pipe(
          map(() => Math.ceil((expiresAt - Date.now()) / 1000)),
          takeWhile((remaining) => remaining > 0),
          distinctUntilChanged(),
          map((remaining) => ({ ...code, remaining })),
        );
      }),
      repeat(),
      takeUntil(timer(TICK_MS, TICK_MS).pipe(filter(() => Date.now() >= hideAt))),
    );
  }

  private openSession(): Promise<string> {
    this.session ??= this.sendAuthenticatorService
      .openSession(this.accessToken())
      .catch((e: unknown) => {
        this.session = undefined;
        throw e;
      });
    return this.session;
  }
}

function toErrorKey(e: unknown): string {
  switch (e instanceof ErrorResponse ? e.statusCode : null) {
    case 401:
      return "sendAuthenticatorConfirmEmailAgain";
    case 404:
      return "sendAccessUnavailable";
    case 429:
      return "sendAuthenticatorTooManyRequests";
    default:
      return "unexpectedErrorSend";
  }
}
