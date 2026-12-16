import { Body, Controller, ForbiddenException, Get, Param, Post, Query, Request, Res, UseGuards } from '@nestjs/common';
import { IsInt, Min, IsOptional, IsString } from 'class-validator';
import { TenantBillingService } from './tenant-billing.service';
import { PlatformSettingsService } from '../platform/settings/platform-settings.service';
import { AuthGuard } from '../auth/auth.guard';

export class CheckoutDto {
  @IsOptional()
  @IsString()
  couponCode?: string;
}

export class VerifyCheckoutDto {
  @IsString() invoiceId: string;
  @IsString() razorpayOrderId: string;
  @IsString() razorpayPaymentId: string;
  @IsString() razorpaySignature: string;
}

export class SeatCheckoutDto {
  @IsInt()
  @Min(1)
  seats: number;

  // v3.33.0 — optional discount code; zeroes the amount → instant purchase.
  @IsOptional()
  @IsString()
  couponCode?: string;
}

@Controller('organization')
@UseGuards(AuthGuard)
export class TenantBillingController {
  constructor(
    private readonly tenantBilling: TenantBillingService,
    private readonly settings: PlatformSettingsService,
  ) {}

  /** Public-safe billing configuration (price per user, trial, freemium cap) */
  @Get('billing/config')
  async getBillingConfig() {
    return this.settings.getPublicConfig();
  }

  /**
   * Module availability for the tenant's plan — the frontend uses this to
   * filter navigation and render upgrade prompts (plan-wise gating).
   */
  @Get('subscription/modules')
  async getSubscriptionModules(@Request() req) {
    return this.tenantBilling.getCompanyModules(req.user.companyId);
  }

  /** GST tax invoice PDF download (letterhead + tax breakup) */
  @Get('billing/invoices/:id/pdf')
  async downloadInvoicePdf(
    @Request() req,
    @Param('id') invoiceId: string,
    @Res() res: any,
  ) {
    const buffer = await this.tenantBilling.renderInvoicePdf(
      req.user.companyId,
      invoiceId,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="invoice-${invoiceId}.pdf"`,
    );
    res.end(buffer);
  }

  /** Live quote: active users x price per user (server-computed) */
  @Get('billing/quote')
  async getBillingQuote(@Request() req) {
    return this.tenantBilling.quote(req.user.companyId);
  }

  /** v3.9: prorated quote for buying `seats` additional seats */
  @Get('billing/seats/quote')
  async getSeatQuote(@Request() req, @Query('seats') seats: string) {
    return this.tenantBilling.seatQuote(req.user.companyId, Number(seats));
  }

  /**
   * v3.9: buy additional seats on the active contract — creates the SEATS
   * invoice + gateway order; verify settles seatsPaid += seats.
   */
  @Post('billing/seats/checkout')
  async seatCheckout(@Request() req, @Body() dto: SeatCheckoutDto) {
    return this.tenantBilling.seatCheckout(
      req.user.companyId,
      Number(dto.seats),
      {
        id: req.user.sub,
        email: req.user.email,
      },
      dto.couponCode,
    );
  }

  /**
   * v3.33.0 — validate a discount code against the live quote so the UI can
   * show the discount before checkout (side-effect free; nothing consumed).
   */
  @Post('billing/coupon/preview')
  async couponPreview(
    @Request() req,
    @Body() dto: { couponCode?: string; mode?: string; seats?: number },
  ) {
    return this.tenantBilling.couponPreview(
      req.user.companyId,
      dto.couponCode || '',
      dto.mode === 'seats' ? 'seats' : 'contract',
      dto.seats,
    );
  }

  /** Create the payable invoice + Razorpay order (amount computed server-side) */
  @Post('billing/checkout')
  async checkout(@Request() req, @Body() dto: CheckoutDto) {
    return this.tenantBilling.checkout(req.user.companyId, dto, {
      id: req.user.sub,
      email: req.user.email,
    });
  }

  /** Verify Razorpay checkout result (server-side HMAC verification) */
  @Post('billing/checkout/verify')
  async verifyCheckout(@Request() req, @Body() dto: VerifyCheckoutDto) {
    return this.tenantBilling.verifyCheckout(req.user.companyId, dto, {
      id: req.user.sub,
      email: req.user.email,
    });
  }

  /**
   * SANDBOX-ONLY payment simulator: completes a pending order through the
   * exact same signature-verification path as a real Razorpay callback.
   * Requires SANDBOX_PAYMENTS=true AND non-production. Never available in prod.
   */
  @Post('billing/checkout/simulate')
  async simulateCheckout(@Request() req, @Body() dto: { invoiceId: string }) {
    if (!this.tenantBilling.isSandboxPayments()) {
      throw new ForbiddenException('Payment simulation is disabled');
    }
    return this.tenantBilling.simulateSandboxPayment(req.user.companyId, dto.invoiceId, {
      id: req.user.sub,
      email: req.user.email,
    });
  }
}
