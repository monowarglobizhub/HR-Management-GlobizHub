import api from "../api";

export const documentsApi = {
  getMyDocuments: async () => {
    const res = await api.get("/documents/me");
    return res.data;
  },

  getAllDocuments: async (params?: any) => {
    const res = await api.get("/documents", { params });
    return res.data;
  },

  getEmployeeDocuments: async (employeeId: string) => {
    const res = await api.get(`/documents/employee/${employeeId}`);
    return res.data;
  },

  uploadDocument: async (formData: FormData) => {
    const res = await api.post("/documents/upload", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data;
  },

  requestDocument: async (payload: { employeeId: string; name: string; category?: string; note?: string }) => {
    const res = await api.post("/documents/request", payload);
    return res.data;
  },

  updateStatus: async (
    documentId: string,
    payload: { status: string; reason?: string; rejectionReason?: string },
  ) => {
    const res = await api.patch(`/documents/${documentId}/status`, {
      status: payload.status,
      rejectionReason: payload.rejectionReason || payload.reason,
    });
    return res.data;
  },

  editDocument: async (
    documentId: string,
    payload: { name: string; category: string; employeeId: string | null },
  ) => {
    const res = await api.patch(`/documents/${documentId}/details`, payload);
    return res.data;
  },

  signDocument: async (documentId: string) => {
    const res = await api.post(`/documents/${documentId}/sign`);
    return res.data;
  },

  deleteDocument: async (documentId: string) => {
    const res = await api.delete(`/documents/${documentId}`);
    return res.data;
  },
};

