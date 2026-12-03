export const BHX_AUTH_PORT = Symbol('BHX_AUTH_PORT');

export interface CreateOtpSessionRequest {
  phoneNumber: string;
  deviceId: string;
}

export interface CheckBhxPhoneRequest {
  phoneNumber: string;
  deviceId: string;
}

export interface CreateOtpSessionResponse {
  sessionId: string;
  expiresIn: number;
}

export interface VerifyOtpRequest {
  sessionId: string;
  otp: string;
  deviceId: string;
}

export interface BhxAuthResult {
  accessToken: string;
  expiresIn: number;
  customerId: string;
  identityKey?: string;
  refreshTokenCookie?: string;
  cartIdCookie?: string;
}

export interface RefreshAccessTokenRequest {
  refreshTokenCookie: string;
  customerId: string;
  deviceId: string;
  phoneNumber: string;
}

export interface BhxAuthPort {
  checkPhoneExists(request: CheckBhxPhoneRequest): Promise<boolean>;
  createOtpSession(
    request: CreateOtpSessionRequest,
  ): Promise<CreateOtpSessionResponse>;
  verifyOtp(request: VerifyOtpRequest): Promise<BhxAuthResult>;
  refreshAccessToken(
    request: RefreshAccessTokenRequest,
  ): Promise<BhxAuthResult>;
}
