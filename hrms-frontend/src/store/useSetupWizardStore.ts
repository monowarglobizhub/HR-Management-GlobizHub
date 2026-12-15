// src/store/useSetupWizardStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export interface WizardInvitedEmployee {
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  department?: string;
  designation?: string;
  role?: string;
}

export interface WizardBranch {
  id?: string;
  name: string;
  type?: 'HEADQUARTERS' | 'BRANCH' | 'REGIONAL' | 'REMOTE';
  country?: string;
  state?: string;
  city?: string;
  address?: string;
  isHeadquarters?: boolean;
  // Branch-wise attendance geofence
  latitude?: number | null;
  longitude?: number | null;
  allowedRadiusMeters?: number | null;
}

// Define the shape of our massive data collection
interface SetupWizardData {
  // Step 1: Basic Info
  companyName: string;
  industry: string;
  companySize: string;
  email: string;
  phone: string;
  website: string;
  adminFirstName: string;
  adminLastName: string;
  adminEmail: string;
  adminPhone: string;
  adminPassword: string;
  adminEmailVerified?: boolean;
  emailVerified?: boolean;

  // Company location (BRANCH IS THE ROOT — drives the HQ branch created at
  // registration and the auto-detected 12h/24h clock format)
  country: string;
  state: string;
  city: string;
  // v3.24.0 — statutory identity + pincode captured at registration
  cin?: string;
  gstin?: string;
  pan?: string;
  pincode?: string;
  timeFormatOverride: "AUTO" | "12h" | "24h";
  holidayRegion: string;
  departments: string[];
  roles: string[];
  salaryComponents: string[];
  leavePolicies: string[];
  shifts: string[];
  branches: string[];
  branchDetails?: WizardBranch[];
  inviteEmails: string;
  invitedEmployees: WizardInvitedEmployee[];

  // Step 2: Settings
  themeColor: string;
  workDays: string[];
  shiftStartTime: string;
  shiftEndTime: string;
  attendanceMethod: string;
  timeZone: string;
  employeeIdFormat: string;
  employeeIdPrefix: string;
  employeeIdDigits: number;
}

interface SetupWizardState {
  currentStep: number;
  formData: SetupWizardData;
  // Phase 1 (account creation) done — user resumes onboarding on every login
  // until phase 2 (org onboarding) is completed.
  accountCreated: boolean;

  // Actions
  nextStep: () => void;
  prevStep: () => void;
  setStep: (step: number) => void;
  updateFormData: (data: Partial<SetupWizardData>) => void;
  markAccountCreated: () => void;
  resetForm: () => void;
}

// Initial empty state (UPDATED)
const initialData: SetupWizardData = {
  companyName: '',
  industry: '',
  companySize: '',
  email: '',
  phone: '',
  website: '',
  adminFirstName: '',
  adminLastName: '',
  adminEmail: '',
  adminPhone: '',
  adminPassword: '',
  country: 'India',
  state: '',
  city: '',
  timeFormatOverride: 'AUTO',
  holidayRegion: 'INDIA',
  departments: ['HR', 'Finance', 'IT', 'Sales', 'Support'], // Sensible defaults
  roles: ["Intern", "Junior Developer", "Developer", "Senior Developer", "Lead", "Manager", "Director"],
  salaryComponents: [
    "Basic",
    "HRA",
    "Medical",
    "Travel",
    "Special Allowance",
    "Bonus",
    "PF",
    "ESI",
    "Professional Tax"
  ],
  leavePolicies: [
    "Casual",
    "Earned",
    "Medical",
    "Maternity",
    "Paternity",
    "Unpaid"
  ],
  shifts: [
    "General",
    "Morning",
    "Flexible"
  ],
  branches: [],
  branchDetails: [],
  inviteEmails: "",
  invitedEmployees: [],

  // Step 2 Defaults
  themeColor: '#10b981', // Default emerald
  workDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  shiftStartTime: '09:00',
  shiftEndTime: '18:00',
  attendanceMethod: 'MANUAL',
  timeZone: typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'Asia/Kolkata',
  employeeIdFormat: '{PREFIX}-{DEPT}-{NUMBER}',
  employeeIdPrefix: '',
  employeeIdDigits: 3,
};

export const useSetupWizardStore = create<SetupWizardState>()(
  persist(
    (set) => ({
      currentStep: 1,
      formData: initialData,
      accountCreated: false,

      nextStep: () => set((state) => ({ currentStep: Math.min(10, state.currentStep + 1) })),
      prevStep: () => set((state) => ({ currentStep: Math.max(1, state.currentStep - 1) })),
      setStep: (step) => set({ currentStep: Math.min(Math.max(1, step), 10) }),

      updateFormData: (newData) =>
        set((state) => ({
          formData: { ...state.formData, ...newData }
        })),

      markAccountCreated: () => set({ accountCreated: true, currentStep: 2 }),

      resetForm: () => set({ currentStep: 1, formData: initialData, accountCreated: false }),
    }),
    {
      name: 'globizhr-setup-wizard',
      storage: createJSONStorage(() => localStorage),
      // Never persist the admin password — it is only needed in memory to
      // call register-basic during phase 1.
      partialize: (state) => {
        const { adminPassword: _pw, ...safeData } = state.formData;
        return {
          currentStep: state.currentStep,
          accountCreated: state.accountCreated,
          formData: safeData,
        } as SetupWizardState;
      },
    }
  )
);
