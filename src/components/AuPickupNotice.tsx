import { getSydneyDateValue } from "../lib/class-campaign";
import { renewalPickupCopy, RENEWAL_PICKUP_SCHEDULE } from "../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import type { Language } from "../lib/i18n";
export function AuPickupNotice({
  language,
  driver = false,
}: {
  language: Language;
  driver?: boolean;
}) {
  const copy = renewalPickupCopy(language);
  const today = getSydneyDateValue();
  return (
    <div className="au-pickup-notice">
      {RENEWAL_PICKUP_SCHEDULE.specialWindows
        .filter(({ endDate }) => today <= endDate)
        .map(({ startDate, notice }) => <p key={startDate}>{notice[language]}</p>)}
      {RENEWAL_PICKUP_SCHEDULE.closureWindows
        .filter(({ endDate }) => today <= endDate)
        .map(({ startDate, notice }) => <p key={`closure-${startDate}`}>{notice[language]}</p>)}
      <p>{copy.hours}</p>
      {driver && <p>{copy.driver}</p>}
    </div>
  );
}
