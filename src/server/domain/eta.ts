/**
 * Delivery ETA calculation per spec:
 *   ETA = longest prep_minutes + (straight-line km * 1.3) / 20 km/h
 * The road factor (1.3) and average courier speed (20 km/h) are documented assumptions.
 */

export const ROAD_FACTOR = 1.3;
export const COURIER_SPEED_KMH = 20;

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371; // Earth mean radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function estimateTravelMinutes(distanceKm: number): number {
  if (distanceKm <= 0) return 0;
  const roadKm = distanceKm * ROAD_FACTOR;
  return (roadKm / COURIER_SPEED_KMH) * 60;
}

export function calculateEtaMinutes(params: {
  prepMinutesList: number[];
  restaurantLat: number;
  restaurantLng: number;
  userLat: number;
  userLng: number;
}): {
  etaMinutes: number;
  prepMinutes: number;
  distanceKm: number;
  travelMinutes: number;
} {
  const prepMinutes =
    params.prepMinutesList.length > 0 ? Math.max(...params.prepMinutesList) : 0;
  const distanceKm = haversineKm(
    params.restaurantLat,
    params.restaurantLng,
    params.userLat,
    params.userLng,
  );
  const travelMinutesRaw = estimateTravelMinutes(distanceKm);
  const travelMinutes = Math.round(travelMinutesRaw);
  const etaMinutes = Math.max(1, Math.ceil(prepMinutes + travelMinutesRaw));

  return {
    etaMinutes,
    prepMinutes,
    distanceKm: Number(distanceKm.toFixed(2)),
    travelMinutes,
  };
}
