import { sydneyDateValue } from "../../appwrite-functions/reservation-api/src/au-renewal-pickup.js";
import { auPickupLocation } from "../lib/au-pickup-location";
import { renewalPickupCopy, RENEWAL_PICKUP_SCHEDULE } from "../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import type { Language } from "../lib/i18n";
import type { PickupDirections } from "../lib/types";

export function PickupLocation({ language, pickupAddress, pickupMapUrl }: PickupDirections & { language: Language }) {
  return <>
    {pickupAddress && <p>{pickupAddress}</p>}
    {pickupMapUrl && <a href={pickupMapUrl} target="_blank" rel="noopener noreferrer">
      {language === 'ko' ? '지도 보기' : 'Open in Google Maps'} ↗
    </a>}
  </>;
}

export function AuPickupNotice({
  language,
  driver = false,
  showAddress = true,
  today = sydneyDateValue(),
  pickupDate,
  pickupAddress,
  pickupMapUrl,
}: PickupDirections & {
  language: Language;
  driver?: boolean;
  showAddress?: boolean;
  today?: string;
  pickupDate?: string;
}) {
  const copy = renewalPickupCopy(language);
  const location = auPickupLocation(pickupDate || today);
  return (
    <div className="au-pickup-notice">
      {RENEWAL_PICKUP_SCHEDULE.specialWindows
        .filter(({ endDate }) => today <= endDate)
        .map(({ startDate, notice }) => <p key={startDate}>{notice[language]}</p>)}
      {RENEWAL_PICKUP_SCHEDULE.closureWindows
        .filter(({ endDate }) => today <= endDate)
        .map(({ startDate, notice }) => <p key={`closure-${startDate}`}>{notice[language]}</p>)}
      {(pickupDate || !location.closure) && <PickupLocation
        language={language}
        pickupAddress={showAddress ? pickupAddress || location.address : undefined}
        pickupMapUrl={pickupAddress && pickupAddress !== location.address ? pickupMapUrl : location.mapUrl}
      />}
      <p>{copy.hours}</p>
      {driver && <details><summary>{language === 'ko' ? '직접 기사를 보내시나요?' : 'Sending your own driver?'}</summary><p>{copy.driver}</p></details>}
    </div>
  );
}
