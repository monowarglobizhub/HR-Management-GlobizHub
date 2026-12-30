import { Injectable, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AttendanceService } from './attendance.service';
import { FaceClockDto, FaceEnrollDto } from './dto/clock-in.dto';

// ==========================================
// v3.44.0 — FACE ID / BIOMETRIC ATTENDANCE
// A face "descriptor" is a 128-dimension vector computed on-device by the
// browser face-recognition runtime (face-api.js models loaded from CDN at
// runtime — no model files are bundled). At enrollment time the employee
// captures 1–5 descriptor samples; at punch time the server matches the
// live descriptor against every enrolled employee of the company using
// euclidean distance (0 = identical). All the normal geofence / network
// verification rules of clock-in / clock-out still apply — Face ID only
// replaces the "who" (authentication), never the "where".
// ==========================================

const DESCRIPTOR_MIN_LENGTH = 64;
const MAX_ENROLL_SAMPLES = 5;

interface ParsedDescriptor {
  v: number[];
}

@Injectable()
export class FaceAttendanceService {
  constructor(
    private prisma: PrismaService,
    private attendance: AttendanceService,
  ) {}

  /** Validate + normalize one descriptor vector. */
  private parseDescriptor(raw: unknown, label: string): ParsedDescriptor {
    if (!Array.isArray(raw) || raw.length < DESCRIPTOR_MIN_LENGTH) {
      throw new BadRequestException(
        `${label} must be an array of at least ${DESCRIPTOR_MIN_LENGTH} numbers.`,
      );
    }
    const v = raw.map((n: any) => Number(n));
    if (v.some((n) => !Number.isFinite(n))) {
      throw new BadRequestException(`${label} contains non-finite values.`);
    }
    return { v };
  }

  /** Euclidean distance between two descriptors (0 = identical). */
  private descriptorDistance(a: number[], b: number[]): number {
    if (a.length !== b.length) return Number.POSITIVE_INFINITY;
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i];
      sum += d * d;
    }
    return Math.sqrt(sum);
  }

  /** Enroll (or re-enroll) the face of an employee. */
  async enroll(
    companyId: string,
    actorEmployeeId: string,
    dto: FaceEnrollDto,
  ) {
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    if (settings && settings.faceIdEnabled === false) {
      throw new BadRequestException(
        'Face ID attendance is disabled for this company. Enable it in Settings → Attendance.',
      );
    }

    // Self-enroll by default; HR / admin may enroll for another employee.
    const targetEmployeeId = dto.employeeId?.trim() || actorEmployeeId;
    if (targetEmployeeId !== actorEmployeeId) {
      const actor = await this.prisma.employee.findUnique({
        where: { id: actorEmployeeId },
        select: { role: true, extraRoles: true, companyId: true },
      });
      if (!actor || actor.companyId !== companyId) {
        throw new ForbiddenException('Access denied.');
      }
      const actorRoles = new Set<string>([
        actor.role,
        ...(Array.isArray((actor as any).extraRoles)
          ? (actor as any).extraRoles
          : []),
      ]);
      if (
        !['OWNER', 'SUPER_ADMIN', 'HR_HEAD', 'MANAGER'].some((r) =>
          actorRoles.has(r),
        )
      ) {
        throw new ForbiddenException(
          'Only HR / management can enroll the face of another employee.',
        );
      }
    }

    const employee = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, companyId },
      select: { id: true, firstName: true, lastName: true, employmentStatus: true },
    });
    if (!employee) {
      throw new BadRequestException('Employee not found in this company.');
    }
    if (employee.employmentStatus === 'TERMINATED') {
      throw new BadRequestException('Cannot enroll a terminated employee.');
    }

    if (!Array.isArray(dto.descriptors) || dto.descriptors.length === 0) {
      throw new BadRequestException(
        'At least one face sample is required to enroll.',
      );
    }
    if (dto.descriptors.length > MAX_ENROLL_SAMPLES) {
      throw new BadRequestException(
        `At most ${MAX_ENROLL_SAMPLES} face samples can be enrolled at once.`,
      );
    }
    const parsed = dto.descriptors.map((d, i) =>
      this.parseDescriptor(d, `Face sample ${i + 1}`),
    );

    // Validate optional photoUrl scheme to prevent javascript:/data:/SSRF payloads
    const rawPhotoUrl = dto.photoUrl?.trim() || null;
    if (
      rawPhotoUrl &&
      !/^(https:\/\/|\/uploads\/)/i.test(rawPhotoUrl)
    ) {
      throw new BadRequestException(
        'photoUrl must be a valid https:// URL or relative /uploads/ path.',
      );
    }

    const enrollment = await this.prisma.faceEnrollment.upsert({
      where: { employeeId: targetEmployeeId },
      create: {
        employeeId: targetEmployeeId,
        companyId,
        descriptors: parsed.map((p) => p.v),
        photoUrl: rawPhotoUrl,
        isActive: true,
        enrolledById: actorEmployeeId,
      },
      update: {
        descriptors: parsed.map((p) => p.v),
        photoUrl: rawPhotoUrl,
        isActive: true,
        enrolledById: actorEmployeeId,
        updatedAt: new Date(),
      },
    });

    return {
      success: true,
      enrolled: true,
      employeeId: targetEmployeeId,
      samples: parsed.length,
      enrolledAt: enrollment.updatedAt,
      message: `Face ID enrolled for ${employee.firstName} ${employee.lastName} with ${parsed.length} sample(s).`,
    };
  }

  /** Enrollment status of the calling employee. */
  async status(companyId: string, employeeId: string) {
    const enrollment = await this.prisma.faceEnrollment.findFirst({
      where: { employeeId, companyId },
      select: { isActive: true, updatedAt: true, photoUrl: true },
    });
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
      select: { faceIdEnabled: true, faceIdMaxDistance: true },
    });
    return {
      faceIdEnabled: settings?.faceIdEnabled ?? true,
      maxDistance: settings?.faceIdMaxDistance ?? 0.55,
      enrolled: !!enrollment?.isActive,
      enrolledAt: enrollment?.updatedAt ?? null,
      photoUrl: enrollment?.photoUrl ?? null,
    };
  }

  /** Remove the calling employee's enrollment (self-service). */
  async remove(companyId: string, employeeId: string) {
    const enrollment = await this.prisma.faceEnrollment.findFirst({
      where: { employeeId, companyId },
      select: { id: true },
    });
    if (!enrollment) {
      throw new BadRequestException('No Face ID enrollment found.');
    }
    await this.prisma.faceEnrollment.delete({ where: { id: enrollment.id } });
    return { success: true, enrolled: false };
  }

  /** Admin: who has enrolled (company-wide). */
  async listEnrollments(companyId: string) {
    const employees = await this.prisma.employee.findMany({
      where: { companyId, employmentStatus: { not: 'TERMINATED' } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        profilePhoto: true,
        department: { select: { name: true } },
        branch: { select: { name: true } },
        faceEnrollment: {
          select: { isActive: true, updatedAt: true, enrolledById: true },
        },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    return employees.map((e) => ({
      employeeId: e.id,
      employeeName: `${e.firstName} ${e.lastName}`.trim(),
      employeeCode: e.employeeCode,
      photoUrl: e.profilePhoto,
      department: e.department?.name ?? null,
      branch: e.branch?.name ?? null,
      enrolled: !!e.faceEnrollment?.isActive,
      enrolledAt: e.faceEnrollment?.updatedAt ?? null,
    }));
  }

  /**
   * FACE CLOCK — the kiosk endpoint. Matches the live descriptor against
   * every enrolled employee of the company, then clocks the matched
   * employee IN or OUT depending on whether they have an open session.
   */
  async clock(companyId: string, dto: FaceClockDto, userIp: string) {
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    if (settings && settings.faceIdEnabled === false) {
      throw new BadRequestException(
        'Face ID attendance is disabled for this company.',
      );
    }

    const live = this.parseDescriptor(dto.descriptor, 'Face descriptor');

    const enrollments = await this.prisma.faceEnrollment.findMany({
      where: { companyId, isActive: true },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            profilePhoto: true,
            employmentStatus: true,
          },
        },
      },
    });

    const maxDistance = settings?.faceIdMaxDistance ?? 0.55;
    let best: {
      employeeId: string;
      name: string;
      code: string | null;
      photoUrl: string | null;
      distance: number;
    } | null = null;

    for (const enrollment of enrollments) {
      if (enrollment.employee.employmentStatus === 'TERMINATED') continue;
      const stored = Array.isArray(enrollment.descriptors)
        ? (enrollment.descriptors as unknown[][])
        : [];
      for (const raw of stored) {
        if (!Array.isArray(raw)) continue;
        const dist = this.descriptorDistance(live.v, raw.map(Number));
        if (Number.isFinite(dist) && (!best || dist < best.distance)) {
          best = {
            employeeId: enrollment.employeeId,
            name: `${enrollment.employee.firstName} ${enrollment.employee.lastName}`.trim(),
            code: enrollment.employee.employeeCode,
            photoUrl: enrollment.employee.profilePhoto,
            distance: dist,
          };
        }
      }
    }

    if (!best || best.distance > maxDistance) {
      throw new BadRequestException(
        'Face not recognized. Ask HR to enroll your Face ID, or use the normal clock buttons.',
      );
    }

    const confidence = Math.max(0, Math.min(1, 1 - best.distance));

    // Decide IN vs OUT: an open attendance record (28h window) means OUT.
    const openRecord = await this.prisma.attendance.findFirst({
      where: {
        employeeId: best.employeeId,
        companyId,
        checkOutTime: null,
        createdAt: { gte: new Date(Date.now() - 28 * 60 * 60 * 1000) },
      },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
    });

    const coords = {
      latitude: dto.latitude,
      longitude: dto.longitude,
      wifiSsid: dto.wifiSsid,
      branchId: dto.branchId,
    };

    let result: any;
    let action: 'CLOCK_IN' | 'CLOCK_OUT';
    if (openRecord) {
      action = 'CLOCK_OUT';
      result = await this.attendance.clockOut(
        best.employeeId,
        companyId,
        { latitude: coords.latitude, longitude: coords.longitude, wifiSsid: coords.wifiSsid },
        userIp,
      );
    } else {
      action = 'CLOCK_IN';
      result = await this.attendance.clockIn(
        best.employeeId,
        companyId,
        {
          latitude: coords.latitude,
          longitude: coords.longitude,
          wifiSsid: coords.wifiSsid,
          branchId: coords.branchId,
        },
        userIp,
      );
    }

    // Stamp Face ID provenance on the attendance row for audit.
    // clockIn returns { attendance }, clockOut returns { data }.
    const attendanceId: string | undefined =
      result?.data?.id ?? result?.attendance?.id;
    if (attendanceId) {
      await this.prisma.attendance
        .update({
          where: { id: attendanceId },
          data: {
            verificationMethod: 'FACE_ID',
            faceMatchConfidence: Math.round(confidence * 100) / 100,
          },
        })
        .catch(() => undefined);
    }

    const nowLabel = new Intl.DateTimeFormat('en-IN', {
      timeZone: settings?.timeZone || 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());

    return {
      matched: true,
      action,
      confidence: Math.round(confidence * 100) / 100,
      employee: {
        id: best.employeeId,
        name: best.name,
        code: best.code,
        photoUrl: best.photoUrl,
      },
      time: nowLabel,
      message: `${best.name} — ${
        action === 'CLOCK_IN' ? 'clocked IN' : 'clocked OUT'
      } at ${nowLabel}.`,
      data: result?.data ?? null,
    };
  }
}
