import api from "../api";

export const authApi = {
  getMe: async () => {
    const res = await api.get("/auth/me");
    return res.data;
  },

  getMyPermissions: async () => {
    const res = await api.get("/auth/me/permissions");
    return res.data;
  },

  login: async (credentials: { email: string; password: string }) => {
    const res = await api.post("/auth/login", credentials);
    return res.data;
  },

  forgotPassword: async (email: string) => {
    const res = await api.post("/auth/forgot-password", { email });
    return res.data;
  },

  resetPassword: async (data: any) => {
    const res = await api.post("/auth/reset-password", data);
    return res.data;
  },

  setPassword: async (data: any) => {
    const res = await api.post("/auth/set-password", data);
    return res.data;
  },

  sendRegistrationOtp: async (email: string) => {
    const res = await api.post("/auth/send-registration-otp", { email });
    return res.data;
  },

  verifyRegistrationOtp: async (email: string, otp: string) => {
    const res = await api.post("/auth/verify-registration-otp", { email, otp });
    return res.data;
  },

  // Phase 1 of the two-phase registration: create the account with basic
  // details + OTP-verified email. Returns access_token + targetUrl to the
  // onboarding wizard; HRMS stays locked until onboarding completes.
  registerBasic: async (data: {
    companyName: string;
    adminFirstName: string;
    adminLastName: string;
    adminEmail: string;
    adminPhone?: string;
    adminPassword: string;
    email?: string;
    phone?: string;
    website?: string;
    // Company location — drives the auto-created HQ branch + 12h/24h format
    country?: string;
    state?: string;
    city?: string;
    timeFormat?: string;
    // v3.24.0 — corporate identity + pincode
    pincode?: string;
    cin?: string;
    gstin?: string;
    pan?: string;
  }) => {
    const res = await api.post("/auth/register-basic", data);
    return res.data;
  },

  // Phase 2: apply the organization onboarding wizard payload (authenticated)
  completeOnboarding: async (data: any) => {
    const res = await api.post("/auth/onboarding/complete", data);
    return res.data;
  },
};

