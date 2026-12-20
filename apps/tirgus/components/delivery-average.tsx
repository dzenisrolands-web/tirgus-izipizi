import type { PublicDeliveryAverage } from "@/lib/tracking-public";

const hours = new Intl.NumberFormat("lv-LV", { maximumFractionDigits: 1 });

export function DeliveryAverage({ average }: { average?: PublicDeliveryAverage }) {
  if (!average || !Number.isFinite(average.averageConfirmationHours)
    || !Number.isFinite(average.averageReadyHours) || average.averageConfirmationHours < 0
    || average.averageReadyHours < average.averageConfirmationHours) return null;

  return (
    <div className="mt-2 space-y-0.5 text-xs text-gray-500">
      <p className="font-medium">Vēsturiskais vidējais laiks kopš apmaksas</p>
      <p>Apstiprināts: {hours.format(average.averageConfirmationHours)} h</p>
      <p>Gatavs saņemšanai: {hours.format(average.averageReadyHours)} h</p>
      <p>Nav piegādes laika garantija.</p>
    </div>
  );
}
