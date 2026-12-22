import { priceRenewalOrder, type RenewalSelection } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { amount } from '../features/au-checkout/model'
import type { ReactNode } from "react";
import { useAuLanguage } from "../lib/au-language";

/** Same selection semantics and class as the existing Pavé detail. */
export function OptionButton({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`cake-detail-option${active ? " is-selected" : ""}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export function QuantityStepper({
  label,
  value,
  onChange,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
}) {
  const { t } = useAuLanguage();
  return (
    <div className="renewal-stepper-field">
      <span>{label}</span>
      <div className="au-pave-quantity" role="group" aria-label={label}>
        <button
          type="button"
          aria-label={`${label} ${t("decrease", "줄이기")}`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </button>
        <output aria-label={label} aria-live="polite">
          {value}
        </output>
        <button
          type="button"
          aria-label={`${label} ${t("increase", "늘리기")}`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}
export function ProductPhoto({
  src,
  srcSet,
  sizes,
  label,
  option = false,
}: {
  src?: string;
  srcSet?: string;
  sizes?: string;
  label: string;
  option?: boolean;
}) {
  const { t } = useAuLanguage();
  return (
    <div className={option ? "renewal-option-photo" : "renewal-product-photo"}>
      {src ? (
        <img src={src} srcSet={srcSet} sizes={sizes} alt={label} loading={option ? "lazy" : "eager"} />
      ) : (
        <div
          className="renewal-photo-slot"
          role="img"
          aria-label={`${label} · ${t("PHOTO COMING SOON", "사진 준비 중")}`}
        >
          <span>{t("PHOTO COMING SOON", "사진 준비 중")}</span>
        </div>
      )}
    </div>
  );
}
export function ViewBag({ lines }: { lines: readonly RenewalSelection[] }) {
  const { t } = useAuLanguage()
  let total = ''
  try {
    total = ' · ' + amount(priceRenewalOrder([...lines], {localPreview: true}).totalPriceCents)
  } catch { /* Leave the bag accessible for review. */ }
  return <>
    <div role="status">{t('Added to bag', '담기 완료')}</div>
    <a className="au-pave-order-button" href="/cart">{t("View bag", "장바구니 보기")}{total}</a>
  </>
}

export function PurchaseBar({
  total,
  disabled,
  onAdd,
  label,
}: {
  total: string;
  disabled: boolean;
  onAdd: () => void;
  label?: string;
}) {
  const { t } = useAuLanguage();
  return (
    <div className="au-pave-sticky-order">
      <div>
        <span>{t("Order total", "주문 합계")}</span>
        <strong aria-live="polite">{total}</strong>
      </div>
      <button
        type="button"
        className="au-pave-order-button"
        disabled={disabled}
        onClick={onAdd}
      >
        {label || t("Add to bag", "장바구니에 담기")}
      </button>
    </div>
  );
}
