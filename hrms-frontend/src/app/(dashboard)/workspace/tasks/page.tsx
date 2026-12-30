"use client";

import api, { API_BASE_URL } from "@/lib/api";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { CheckSquare, Plus, Loader2, Calendar, ClipboardList, Clock, CheckCircle2, User, Play, ListTodo, Building2, Users2, Briefcase } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { TableSkeleton } from "@/components/skeletons";
import { useViewMode } from "@/context/ViewModeContext";
import { organizationApi } from "@/lib/api/organization";
import { designationsApi } from "@/lib/api/designations";
import { btn, PageHeader, SectionCard, StatCard, statsGrid } from "@/components/ui/kit";
import { DonutChart, HBars } from "@/components/ui/charts";

// v3.9.9: a task can target a specific employee, an entire branch, a
// department or a designation — everyone in the target group sees it under
// "My Tasks" and can update its status.
type AssigneeType = "EMPLOYEE" | "BRANCH" | "DEPARTMENT" | "DESIGNATION";

const ASSIGNEE_TYPE_LABELS: Record<AssigneeType, string> = {
  EMPLOYEE: "Employee",
  BRANCH: "Branch (everyone in branch)",
  DEPARTMENT: "Department (everyone in department)",
  DESIGNATION: "Designation (everyone with that designation)",
};

export default function TasksPage() {
  const queryClient = useQueryClient();

  const [taskForm, setTaskForm] = useState({
    assigneeType: "EMPLOYEE" as AssigneeType,
    employeeId: "",
    branchId: "",
    departmentId: "",
    designationId: "",
    title: "",
    description: "",
    dueDate: "",
  });
  const [isAssignOpen, setIsAssignOpen] = useState(false);

  // Consume profile and active role from global ViewModeContext
  const { user, activeRole, isLoading: loadingProfile } = useViewMode();

  const isAdmin = ["SUPER_ADMIN", "OWNER", "HR_HEAD", "MANAGER"].includes(
    String(activeRole || ""),
  );

  // 2. Fetch Employee's Own Tasks
  const { data: myTasks, isLoading: loadingMyTasks } = useQuery({
    queryKey: ["myTasks"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/tasks/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return res.data;
    }
  });

  // 3. Fetch Company Tasks (Admins only)
  const { data: companyTasks, isLoading: loadingCompanyTasks } = useQuery({
    queryKey: ["companyTasks"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/tasks`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return res.data;
    },
    enabled: isAdmin
  });

  // 4. Fetch Employees (for Assign Task selector, Admins only)
  const { data: employees } = useQuery({
    queryKey: ["employeesListTasks"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/employees`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return res.data;
    },
    enabled: isAdmin
  });

  // v3.9.9: branches / departments / designations for group-target assignment
  const { data: branches } = useQuery({
    queryKey: ["taskBranches"],
    queryFn: () => organizationApi.getBranches(),
    enabled: isAdmin,
  });
  const { data: departments } = useQuery({
    queryKey: ["taskDepartments"],
    queryFn: () => organizationApi.getDepartments(),
    enabled: isAdmin,
  });
  const { data: designations } = useQuery({
    queryKey: ["taskDesignations"],
    queryFn: async () => {
      const res = await designationsApi.getAll?.();
      return res;
    },
    enabled: isAdmin,
  });

  // 5. Mutation: Create Task (Admin/HR)
  const createTaskMutation = useMutation({
    mutationFn: async (payload: typeof taskForm) => {
      const token = localStorage.getItem("hrms_token");
      await api.post(`/tasks`, payload, {
        headers: { Authorization: `Bearer ${token}` }
      });
    },
    onSuccess: () => {
      setIsAssignOpen(false);
      setTaskForm({
        assigneeType: "EMPLOYEE",
        employeeId: "",
        branchId: "",
        departmentId: "",
        designationId: "",
        title: "",
        description: "",
        dueDate: "",
      });
      queryClient.invalidateQueries({ queryKey: ["companyTasks"] });
      queryClient.invalidateQueries({ queryKey: ["myTasks"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to create task");
    }
  });

  // 6. Mutation: Update Task Status (Employee)
  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const token = localStorage.getItem("hrms_token");
      await api.patch(`/tasks/${id}/status`, { status }, {
        headers: { Authorization: `Bearer ${token}` }
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["myTasks"] });
      queryClient.invalidateQueries({ queryKey: ["companyTasks"] });
    }
  });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "COMPLETED":
        // Explicit text-white: the default Badge text token (amber in light
        // theme) was unreadable on saturated pill backgrounds.
        return <Badge className="bg-emerald-500 hover:bg-emerald-600 text-white border-transparent">Completed</Badge>;
      case "IN_PROGRESS":
        return <Badge className="bg-blue-500 hover:bg-blue-600 text-white border-transparent">In Progress</Badge>;
      default:
        return <Badge className="bg-slate-400 hover:bg-slate-500 text-white border-transparent">Pending</Badge>;
    }
  };

  /** Human label for who/what a task is assigned to (v3.9.9 targets). */
  const targetLabel = (task: any): { text: string; icon: "user" | "branch" | "dept" | "desig" } => {
    switch (task.assigneeType) {
      case "BRANCH":
        return { text: task.branch?.name || "Branch", icon: "branch" };
      case "DEPARTMENT":
        return { text: task.department?.name || "Department", icon: "dept" };
      case "DESIGNATION":
        return { text: task.designation?.name || "Designation", icon: "desig" };
      default:
        return {
          text: task.employee
            ? `${task.employee.firstName} ${task.employee.lastName}`
            : `${user?.firstName ?? ""} ${user?.lastName ?? ""}`,
          icon: "user",
        };
    }
  };

  const TargetChip = ({ task }: { task: any }) => {
    const t = targetLabel(task);
    const Icon =
      t.icon === "branch" ? Building2 :
      t.icon === "dept" ? Users2 :
      t.icon === "desig" ? Briefcase : User;
    return (
      <Badge variant="outline" className="text-[10px] font-medium bg-muted/40 gap-1 max-w-full">
        <Icon className="w-3 h-3 shrink-0 text-primary" />
        <span className="truncate">{t.text}</span>
      </Badge>
    );
  };

  const targetSelected =
    (taskForm.assigneeType === "EMPLOYEE" && !!taskForm.employeeId) ||
    (taskForm.assigneeType === "BRANCH" && !!taskForm.branchId) ||
    (taskForm.assigneeType === "DEPARTMENT" && !!taskForm.departmentId) ||
    (taskForm.assigneeType === "DESIGNATION" && !!taskForm.designationId);

  // v3.14.0: task insights derived from the already-loaded task lists
  const isOverdue = (t: any) =>
    !!t.dueDate && t.status !== "COMPLETED" && new Date(t.dueDate).getTime() < Date.now();

  const myStats = useMemo(() => {
    const tasks = myTasks || [];
    return {
      open: tasks.filter((t: any) => t.status === "PENDING").length,
      inProgress: tasks.filter((t: any) => t.status === "IN_PROGRESS").length,
      completed: tasks.filter((t: any) => t.status === "COMPLETED").length,
      overdue: tasks.filter(isOverdue).length,
    };
  }, [myTasks]);

  const companyStats = useMemo(() => {
    const tasks = companyTasks || [];
    const count = (s: string) => tasks.filter((t: any) => t.status === s).length;
    return [
      { label: "pending", value: count("PENDING") },
      { label: "in progress", value: count("IN_PROGRESS") },
      { label: "completed", value: count("COMPLETED") },
    ];
  }, [companyTasks]);

  if (loadingProfile || loadingMyTasks || (isAdmin && loadingCompanyTasks)) {
    return (
      <div className="p-8 max-w-6xl mx-auto">
        <TableSkeleton rowCount={5} columnCount={5} title="Tasks Dashboard" subtitle="Manage, assign, and track workspace operations." showAvatar={false} />
      </div>
    );
  }

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8 font-sans">
      <PageHeader
        icon={CheckSquare}
        title="Tasks Dashboard"
        description="Manage, assign, and track workspace operations."
        actions={isAdmin && (
          <Dialog open={isAssignOpen} onOpenChange={setIsAssignOpen}>
            <DialogTrigger className={btn.primary}>
              <Plus className="w-4 h-4" /> Assign Task
            </DialogTrigger>
            <DialogContent className="bg-card rounded-2xl">
              <DialogHeader>
                <DialogTitle>Assign Task</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 pt-4">
                {/* v3.9.9: assignment target type */}
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase">Assign To</label>
                  <select
                    className="w-full border rounded-lg p-2.5 text-sm bg-white mt-1"
                    value={taskForm.assigneeType}
                    onChange={(e) =>
                      setTaskForm({ ...taskForm, assigneeType: e.target.value as AssigneeType })
                    }
                  >
                    {(Object.keys(ASSIGNEE_TYPE_LABELS) as AssigneeType[]).map((t) => (
                      <option key={t} value={t}>
                        {ASSIGNEE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                {taskForm.assigneeType === "EMPLOYEE" && (
                  <div>
                    <label className="text-xs font-bold text-slate-600 uppercase">Select Employee</label>
                    <select
                      className="w-full border rounded-lg p-2.5 text-sm bg-white mt-1"
                      value={taskForm.employeeId}
                      onChange={(e) => setTaskForm({ ...taskForm, employeeId: e.target.value })}
                    >
                      <option value="">-- Choose Employee --</option>
                      {employees?.map((emp: any) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.firstName} {emp.lastName}
                          {emp.employeeCode ? ` (${emp.employeeCode})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {taskForm.assigneeType === "BRANCH" && (
                  <div>
                    <label className="text-xs font-bold text-slate-600 uppercase">Select Branch</label>
                    <select
                      className="w-full border rounded-lg p-2.5 text-sm bg-white mt-1"
                      value={taskForm.branchId}
                      onChange={(e) => setTaskForm({ ...taskForm, branchId: e.target.value })}
                    >
                      <option value="">-- Choose Branch --</option>
                      {(branches as any[])?.map((b: any) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                          {b.isHeadquarters ? " (HQ)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {taskForm.assigneeType === "DEPARTMENT" && (
                  <div>
                    <label className="text-xs font-bold text-slate-600 uppercase">Select Department</label>
                    <select
                      className="w-full border rounded-lg p-2.5 text-sm bg-white mt-1"
                      value={taskForm.departmentId}
                      onChange={(e) => setTaskForm({ ...taskForm, departmentId: e.target.value })}
                    >
                      <option value="">-- Choose Department --</option>
                      {(departments as any[])?.map((d: any) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                          {d.branch?.name ? ` — ${d.branch.name}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {taskForm.assigneeType === "DESIGNATION" && (
                  <div>
                    <label className="text-xs font-bold text-slate-600 uppercase">Select Designation</label>
                    <select
                      className="w-full border rounded-lg p-2.5 text-sm bg-white mt-1"
                      value={taskForm.designationId}
                      onChange={(e) => setTaskForm({ ...taskForm, designationId: e.target.value })}
                    >
                      <option value="">-- Choose Designation --</option>
                      {(designations as any[])?.map((d: any) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase">Task Title</label>
                  <Input
                    placeholder="e.g. Upload compliance certificate"
                    value={taskForm.title}
                    onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase">Description</label>
                  <Textarea
                    placeholder="Provide details about the task..."
                    value={taskForm.description}
                    onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                    className="mt-1 resize-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase">Due Date</label>
                  <Input
                    type="date"
                    value={taskForm.dueDate}
                    onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                    className="mt-1"
                  />
                </div>
                <Button
                  onClick={() => createTaskMutation.mutate(taskForm)}
                  disabled={createTaskMutation.isPending || !targetSelected || !taskForm.title}
                  className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg mt-2"
                >
                  {createTaskMutation.isPending ? "Assigning..." : "Assign Task"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      />

      {/* Task insights (v3.14.0) — derived from the loaded task lists */}
      <div className="space-y-4">
        <div className={statsGrid}>
          <StatCard icon={ListTodo} label="My open tasks" value={String(myStats.open + myStats.inProgress)} hint={`${myStats.inProgress} in progress`} />
          <StatCard icon={Clock} label="My overdue" value={String(myStats.overdue)} hint="past due date" tone={myStats.overdue > 0 ? "rose" : "slate"} />
          <StatCard icon={CheckCircle2} label="My completed" value={String(myStats.completed)} tone="emerald" />
          {isAdmin && (
            <StatCard icon={ClipboardList} label="Company roster" value={String((companyTasks || []).length)} hint={`${companyStats[2].value} completed`} tone="violet" />
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(myTasks || []).length > 0 && (
            <SectionCard title="My tasks by status" subtitle="Your current workload">
              <DonutChart
                data={[
                  { label: "Pending", value: myStats.open },
                  { label: "In progress", value: myStats.inProgress },
                  { label: "Completed", value: myStats.completed },
                ].filter((d) => d.value > 0)}
                centerValue={String(myStats.open + myStats.inProgress)}
                centerLabel="open"
              />
            </SectionCard>
          )}
          {isAdmin && (companyTasks || []).length > 0 && (
            <SectionCard title="Company roster by status" subtitle={`${(companyTasks || []).length} task(s) across the company`}>
              <HBars data={companyStats} />
            </SectionCard>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left/Middle Columns: Employee Checklist */}
        <div className={`${isAdmin ? "lg:col-span-2" : "lg:col-span-3"} space-y-4`}>
          <h2 className="text-lg font-bold text-slate-800 flex items-center">
            <ClipboardList className="w-5 h-5 mr-2 text-indigo-500" /> My Tasks
          </h2>

          <div className="space-y-4">
            {myTasks && myTasks.length > 0 ? (
              myTasks.map((task: any) => (
                <Card key={task.id} className="border-slate-200 shadow-sm">
                  <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                    <div>
                      <CardTitle className="text-base font-bold text-slate-900">{task.title}</CardTitle>
                      {task.dueDate && (
                        <CardDescription className="flex items-center text-xs mt-1">
                          <Calendar className="w-3.5 h-3.5 mr-1 text-slate-400" /> Due:{" "}
                          {new Date(task.dueDate).toLocaleDateString()}
                        </CardDescription>
                      )}
                    </div>
                    <div>{getStatusBadge(task.status)}</div>
                  </CardHeader>
                  <CardContent className="pt-2 space-y-4">
                    {task.description && <p className="text-xs text-slate-600 leading-relaxed">{task.description}</p>}

                    {/* v3.9.9: who/what this task is assigned to */}
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
                      <span className="text-slate-400">Assigned to:</span>
                      <TargetChip task={task} />
                    </div>

                    <div className="flex space-x-2 pt-2 border-t">
                      {task.status !== "IN_PROGRESS" && task.status !== "COMPLETED" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => updateStatusMutation.mutate({ id: task.id, status: "IN_PROGRESS" })}
                          className="text-xs text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/40 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20"
                        >
                          <Play className="w-3.5 h-3.5 mr-1" /> Start Work
                        </Button>
                      )}
                      {task.status !== "COMPLETED" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => updateStatusMutation.mutate({ id: task.id, status: "COMPLETED" })}
                          className="text-xs text-emerald-700 dark:text-emerald-300 border-emerald-400 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Mark Complete
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))
            ) : (
              <div className="text-center py-12 border border-dashed border-slate-300 dark:border-slate-600 rounded-2xl bg-card text-muted-foreground">
                <ListTodo className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500 mb-2" />
                <p className="text-sm">You have no tasks assigned to you.</p>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Company Board (Admin only) */}
        {isAdmin && (
          <div className="lg:col-span-1 space-y-4">
            <h2 className="text-lg font-bold text-slate-800 flex items-center">
              <ClipboardList className="w-5 h-5 mr-2 text-emerald-500" /> Company Task Roster
            </h2>

            <div className="space-y-3">
              {companyTasks && companyTasks.length > 0 ? (
                companyTasks.map((task: any) => (
                  <Card key={task.id} className="border-slate-200 shadow-sm p-4 space-y-3">
                    <div className="flex justify-between items-start gap-2">
                      <h4 className="font-bold text-sm text-slate-900">{task.title}</h4>
                      {getStatusBadge(task.status)}
                    </div>

                    <div className="flex items-center text-xs text-slate-500 min-w-0">
                      <span className="text-slate-400 mr-1.5 shrink-0">Assigned to:</span>
                      <TargetChip task={task} />
                    </div>

                    {task.dueDate && (
                      <div className="flex items-center text-xs text-slate-500">
                        <Clock className="w-3.5 h-3.5 mr-1 text-slate-400" />
                        <span>Due: {new Date(task.dueDate).toLocaleDateString()}</span>
                      </div>
                    )}
                  </Card>
                ))
              ) : (
                <p className="text-center text-xs text-slate-400 py-8">No tasks assigned across the company.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
