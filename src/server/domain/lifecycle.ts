import type { OrderStatus } from "./types";

/**
 * Order lifecycle computed purely from timestamps (no background cron needed):
 *   PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 * Cancellation is allowed up to and including ACCEPTED (documented assumption).
 */

export const STAGE_OFFSETS_MINUTES = {
  ACCEPTED: 1,
  PREPARING: 3,
  OUT_FOR_DELIVERY: 10,
  DELIVERED: 25,
} as const;

export interface TimelineEntry {
  status: Exclude<OrderStatus, "CANCELLED">;
  at: string;
  reached: boolean;
}

export function getNow(): Date {
  const override = process.env.TWIGGY_NOW_ISO;
  if (override) {
    const parsed = new Date(override);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function computeOrderLifecycle(params: {
  placedAt: Date;
  cancelledAt: Date | null;
  etaMinutes?: number;
  now?: Date;
}): {
  status: OrderStatus;
  canCancel: boolean;
  timeline: TimelineEntry[];
} {
  const now = params.now ?? getNow();
  const deliveredOffsetMs =
    Math.max(
      STAGE_OFFSETS_MINUTES.DELIVERED,
      params.etaMinutes ?? STAGE_OFFSETS_MINUTES.DELIVERED,
    ) * 60_000;
  const acceptedAt = new Date(
    params.placedAt.getTime() + STAGE_OFFSETS_MINUTES.ACCEPTED * 60_000,
  );
  const preparingAt = new Date(
    params.placedAt.getTime() + STAGE_OFFSETS_MINUTES.PREPARING * 60_000,
  );
  const outForDeliveryAt = new Date(
    params.placedAt.getTime() +
      Math.min(
        STAGE_OFFSETS_MINUTES.OUT_FOR_DELIVERY * 60_000,
        Math.floor(deliveredOffsetMs * 0.55),
      ),
  );
  const deliveredAt = new Date(params.placedAt.getTime() + deliveredOffsetMs);

  const stages: Array<{ status: Exclude<OrderStatus, "CANCELLED">; at: Date }> = [
    { status: "PLACED", at: params.placedAt },
    { status: "ACCEPTED", at: acceptedAt },
    { status: "PREPARING", at: preparingAt },
    { status: "OUT_FOR_DELIVERY", at: outForDeliveryAt },
    { status: "DELIVERED", at: deliveredAt },
  ];

  const nowMs = now.getTime();
  let computed: Exclude<OrderStatus, "CANCELLED"> = "PLACED";
  for (const stage of stages) {
    if (nowMs >= stage.at.getTime()) {
      computed = stage.status;
    }
  }

  const timeline: TimelineEntry[] = stages.map((stage) => ({
    status: stage.status,
    at: stage.at.toISOString(),
    reached: params.cancelledAt
      ? stage.at.getTime() <= params.cancelledAt.getTime()
      : nowMs >= stage.at.getTime(),
  }));

  if (params.cancelledAt) {
    return {
      status: "CANCELLED",
      canCancel: false,
      timeline,
    };
  }

  const canCancel = computed === "PLACED" || computed === "ACCEPTED";
  return {
    status: computed,
    canCancel,
    timeline,
  };
}
