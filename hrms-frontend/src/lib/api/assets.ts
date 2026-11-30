import api from "../api";

export interface AssetCategory {
  id: string;
  name: string;
  description: string | null;
  _count?: { assets: number };
}

export interface AssetEmployee {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  employeeCode: string | null;
  designation?: { name: string } | null;
}

export interface Asset {
  id: string;
  assetTag: string;
  name: string;
  categoryId: string | null;
  category: { id: string; name: string } | null;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  purchaseDate: string | null;
  purchaseCost: number | null;
  status: "AVAILABLE" | "ASSIGNED" | "MAINTENANCE" | "RETIRED";
  condition: string | null;
  location: string | null;
  notes: string | null;
  currentAssignee: AssetEmployee | null;
  createdAt: string;
}

export interface AssetAssignment {
  id: string;
  assetId: string;
  asset: Asset & { category: { id: string; name: string } | null };
  employee: AssetEmployee;
  assignedAt: string;
  dueReturnDate: string | null;
  returnedAt: string | null;
  returnCondition: string | null;
  status: "ASSIGNED" | "RETURNED" | "OVERDUE";
  notes: string | null;
}

export interface MaintenanceLog {
  id: string;
  assetId: string;
  type: string;
  description: string | null;
  vendor: string | null;
  cost: number | null;
  scheduledDate: string | null;
  completedDate: string | null;
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  createdAt: string;
}

export interface AssetDetail extends Asset {
  assignments: Array<AssetAssignment & { employee: AssetEmployee }>;
  maintenanceLogs: MaintenanceLog[];
}

export interface AssetStats {
  total: number;
  totalValue: number;
  byStatus: Array<{ status: string; count: number; value: number }>;
  byCategory: Array<{ category: string; count: number }>;
  overdueReturns: number;
  openMaintenance: number;
}

export interface MyAssets {
  current: Array<AssetAssignment & { asset: Asset & { category: { id: string; name: string } | null } }>;
  history: Array<AssetAssignment & { asset: Asset & { category: { id: string; name: string } | null } }>;
}

export const assetsApi = {
  // admin
  stats: () => api.get<AssetStats>("/assets/stats").then((r) => r.data),
  list: (params?: {
    status?: string;
    categoryId?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }) => api.get("/assets", { params }).then((r) => r.data),
  detail: (id: string) => api.get<AssetDetail>(`/assets/${id}`).then((r) => r.data),
  create: (data: Record<string, unknown>) => api.post("/assets", data).then((r) => r.data),
  update: (id: string, data: Record<string, unknown>) =>
    api.put(`/assets/${id}`, data).then((r) => r.data),
  remove: (id: string) => api.delete(`/assets/${id}`),
  assign: (id: string, data: { employeeId: string; dueReturnDate?: string; notes?: string }) =>
    api.post(`/assets/${id}/assign`, data).then((r) => r.data),
  return: (id: string, data: { condition?: string; notes?: string }) =>
    api.post(`/assets/${id}/return`, data),
  addMaintenance: (
    id: string,
    data: { type: string; description?: string; vendor?: string; cost?: number; scheduledDate?: string },
  ) => api.post(`/assets/${id}/maintenance`, data),
  completeMaintenance: (logId: string, data: { completedDate?: string; cost?: number; outcome?: string }) =>
    api.post(`/assets/maintenance/${logId}/complete`, data),
  cancelMaintenance: (logId: string) => api.post(`/assets/maintenance/${logId}/cancel`),
  categories: () => api.get<AssetCategory[]>("/assets/categories").then((r) => r.data),
  createCategory: (data: { name: string; description?: string }) =>
    api.post("/assets/categories", data).then((r) => r.data),
  updateCategory: (id: string, data: { name?: string; description?: string }) =>
    api.put(`/assets/categories/${id}`, data),
  deleteCategory: (id: string) => api.delete(`/assets/categories/${id}`),
  directory: (q?: string) =>
    api.get<AssetEmployee[]>("/assets/directory", { params: q ? { q } : undefined }).then((r) => r.data),
  // employee self-service
  myAssets: () => api.get<MyAssets>("/assets/my").then((r) => r.data),
};
