import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  decryptSecret,
  encryptSecret,
} from '../../../shared/encryption.helper';
import type { EnvironmentVariables } from '../../../config/env.validation';

/** Encrypts the Meta token and app secret before they reach the database. */
@Injectable()
export class WaCampaignSecretService {
  private readonly logger = new Logger(WaCampaignSecretService.name);

  constructor(
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  private get key(): string {
    return this.config.getOrThrow('WHATSAPP_CAMPAIGN_ENCRYPTION_KEY', {
      infer: true,
    });
  }

  encrypt(plain: string): string {
    return encryptSecret(plain, this.key);
  }

  /** Shows only the last 4 characters of a secret. */
  mask(plain: string | null): string | null {
    if (!plain) return null;
    return plain.length <= 4 ? '****' : `****${plain.slice(-4)}`;
  }

  /** Returns null when missing or undecryptable (for example after a key change). */
  decryptSafe(ciphertext: string | null | undefined): string | null {
    if (!ciphertext) return null;
    try {
      return decryptSecret(ciphertext, this.key);
    } catch {
      this.logger.error('Failed to decrypt a WhatsApp campaign secret.');
      return null;
    }
  }
}
