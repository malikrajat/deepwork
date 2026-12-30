import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  email,
  form,
  FormField,
  maxLength,
  pattern,
  required,
  submit,
  validate,
} from '@angular/forms/signals';
import { CONTACT_LINKS } from '../../core/constants/about.constants';
import { ContactFormModel, createContactFormDefaults } from '../../shared/models/form.models';
import { FormFieldWrapperComponent } from '../../shared/components/form-field/form-field-wrapper.component';
import { ExternalLinkDirective } from '../../shared/directives/external-link.directive';
import { noXss, trimmedRequired } from '../../shared/validators/form-validators';
import { ContactService } from '../../core/services/contact.service';
import { HCaptchaService } from '../../core/services/hcaptcha.service';
import { LanguageRequestPanelComponent } from '../../shared/components/language-request-panel/language-request-panel.component';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { isDesktopRuntime } from '../../core/utils/platform.util';
import '../../core/i18n/packs/contact';

/** Where the browser build's contact form lives. */
const WEB_CONTACT_URL = 'https://app.deepwork.rajatmalik.dev/contact';

/** A mobile number is optional, so an empty value is allowed; a filled one has to look like one. */
const PHONE_PATTERN = /^[+()\d\s-]{6,20}$/;

const NAME_MAX_LENGTH = 120;
const EMAIL_MAX_LENGTH = 254;
const MESSAGE_MAX_LENGTH = 2000;

/**
 * Contact: the form, and every other way to reach the developer.
 *
 * The form is deliberately short — a name and a message, with email and mobile
 * optional — because the reason someone opens this page is to say something,
 * not to fill in a record. The direct channels sit beside it for people who
 * would rather use one of those.
 */
@Component({
  selector: 'app-contact',
  imports: [
    FormField,
    FormFieldWrapperComponent,
    RouterLink,
    ExternalLinkDirective,
    LanguageRequestPanelComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './contact.component.html',
  styleUrl: './contact.component.css',
})
export class ContactComponent {
  private readonly contactService = inject(ContactService);
  private readonly captcha = inject(HCaptchaService);
  protected readonly i18n = inject(I18nService);

  /**
   * The desktop build does not run third-party contact/captcha scripts in its
   * privileged webview (see the desktop CSP); the form lives on the website.
   */
  readonly isDesktopApp = isDesktopRuntime();
  readonly webContactUrl = WEB_CONTACT_URL;

  readonly contacts = CONTACT_LINKS;
  readonly emailLink = CONTACT_LINKS.find((link) => link.kind === 'email')!;
  readonly channels = CONTACT_LINKS.filter((link) => link.kind !== 'email');
  readonly emailUrl = `mailto:${this.emailLink.value}`;

  private readonly captchaHost = viewChild<ElementRef<HTMLDivElement>>('captchaHost');

  /** Why the captcha could not be drawn, if it could not. */
  readonly captchaError = this.captcha.error;

  /** True while a message is on its way to Web3Forms. */
  readonly submitting = signal(false);

  /** Why the last attempt failed, in a sentence beside the button. */
  readonly submitError = signal<string | null>(null);

  constructor() {
    // The widget needs a real element, so it is drawn once the first paint has
    // produced the container it lives in. The desktop build never loads it.
    afterNextRender(() => {
      if (!this.isDesktopApp) void this.mountCaptcha();
    });
  }

  readonly contactModel = signal<ContactFormModel>(createContactFormDefaults());
  readonly contactForm = form(this.contactModel, (s) => {
    required(s.name, { message: this.i18n.t('pages.contact.validation.nameRequired') });
    validate(s.name, trimmedRequired);
    validate(s.name, noXss);
    maxLength(s.name, NAME_MAX_LENGTH, {
      message: this.i18n.t('pages.contact.validation.nameMax', { max: NAME_MAX_LENGTH }),
    });

    email(s.email, { message: this.i18n.t('pages.contact.validation.emailInvalid') });
    maxLength(s.email, EMAIL_MAX_LENGTH, {
      message: this.i18n.t('pages.contact.validation.emailMax', { max: EMAIL_MAX_LENGTH }),
    });

    pattern(s.mobile, PHONE_PATTERN, {
      message: this.i18n.t('pages.contact.validation.mobileInvalid'),
    });

    required(s.message, { message: this.i18n.t('pages.contact.validation.messageRequired') });
    validate(s.message, trimmedRequired);
    validate(s.message, noXss);
    maxLength(s.message, MESSAGE_MAX_LENGTH, {
      message: this.i18n.t('pages.contact.validation.messageMax', { max: MESSAGE_MAX_LENGTH }),
    });
  });

  /** True once the form has been submitted; the confirmation replaces the form. */
  readonly sent = signal(false);

  async submitForm(event: Event): Promise<void> {
    event.preventDefault();
    if (this.isDesktopApp) return;
    if (this.submitting() || this.contactForm().invalid()) return;

    const captchaToken = this.captcha.token();
    if (!captchaToken) {
      this.submitError.set(this.i18n.t('pages.contact.form.captchaRequired'));
      return;
    }

    this.submitError.set(null);
    this.submitting.set(true);

    try {
      const delivered = await submit(this.contactForm, async () => {
        await this.contactService.send({ ...this.contactModel(), captchaToken });
      });

      // `submit` answers false when the form was not valid; nothing was sent.
      if (!delivered) return;

      this.contactForm().reset(createContactFormDefaults());
      this.captcha.reset();
      this.sent.set(true);
    } catch (error) {
      this.submitError.set(
        error instanceof Error && error.message
          ? error.message
          : this.i18n.t('pages.contact.form.sendFailed'),
      );
      // A captcha token is single-use, so a retry needs a fresh one.
      this.captcha.reset();
    } finally {
      this.submitting.set(false);
    }
  }

  writeAnother(): void {
    this.sent.set(false);
    this.submitError.set(null);
    this.captcha.reset();
  }

  private async mountCaptcha(): Promise<void> {
    if (this.isDesktopApp) return;
    const host = this.captchaHost()?.nativeElement;
    if (!host) return;
    await this.captcha.render(host);
  }
}
