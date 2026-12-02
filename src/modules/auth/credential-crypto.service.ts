import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

@Injectable()
export class CredentialCryptoService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const encodedKey = config.get<string>('CREDENTIAL_ENCRYPTION_KEY');
    const key = encodedKey ? Buffer.from(encodedKey, 'base64') : Buffer.alloc(0);
    if (
      !encodedKey ||
      key.length !== 32 ||
      key.toString('base64') !== encodedKey
    ) {
      throw new InternalServerErrorException(
        'CREDENTIAL_ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key',
      );
    }
    this.key = key;
  }

  encrypt(plaintext: string): string {
    if (plaintext.length === 0) {
      throw new InternalServerErrorException(
        'Cannot encrypt an empty BHX refresh cookie',
      );
    }
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    return [
      'v1',
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  decrypt(encryptedValue: string): string {
    const [version, encodedIv, encodedTag, encodedCiphertext, extra] =
      encryptedValue.split('.');
    if (
      version !== 'v1' ||
      !encodedIv ||
      !encodedTag ||
      !encodedCiphertext ||
      extra !== undefined
    ) {
      throw new InternalServerErrorException(
        'Stored BHX refresh cookie has an invalid encrypted format',
      );
    }

    try {
      const decipher = createDecipheriv(
        ALGORITHM,
        this.key,
        Buffer.from(encodedIv, 'base64url'),
      );
      decipher.setAuthTag(Buffer.from(encodedTag, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(encodedCiphertext, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new InternalServerErrorException(
        'Stored BHX refresh cookie could not be decrypted; verify CREDENTIAL_ENCRYPTION_KEY',
      );
    }
  }
}
