import { clampPage } from "@/utils/pager.js";

export function IotPager({ page, pageCount, onPageChange, ariaLabel }) {
  const safePage = clampPage(page, pageCount);
  if (pageCount <= 1) return null;

  return (
    <nav className="iot-pager" aria-label={ariaLabel}>
      <button type="button" disabled={safePage <= 1} onClick={() => onPageChange(safePage - 1)}>
        Previous
      </button>
      {Array.from({ length: pageCount }, (_, i) => i + 1).map((item) => (
        <button
          key={item}
          type="button"
          className={"iot-pager-page" + (item === safePage ? " is-active" : "")}
          aria-current={item === safePage ? "page" : undefined}
          onClick={() => onPageChange(item)}
        >
          {item}
        </button>
      ))}
      <button type="button" disabled={safePage >= pageCount} onClick={() => onPageChange(safePage + 1)}>
        Next
      </button>
    </nav>
  );
}
