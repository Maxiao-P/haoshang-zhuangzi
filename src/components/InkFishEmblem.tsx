import { useId } from 'react';
export function InkFishEmblem({ landscape = false }: { landscape?: boolean }) {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      className={landscape ? 'landscape' : 'emblem'}
      viewBox={landscape ? '0 0 600 400' : '276 203 194 133'}
      fill="currentColor"
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".45" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {landscape && (
        <>
          <circle cx="382" cy="103" r="32" fill="var(--ochre)" opacity=".34" />
          <g fill={'url(#' + id + ')'}>
            <path
              opacity=".45"
              d="M5 205Q80 194 153 146T230 113Q249 118 263 110T301 121L379 161Q447 143 503 86T600 60V224H5Z"
            />
            <path
              opacity=".7"
              d="M124 213Q198 182 253 157T328 157Q369 177 416 159T512 116Q540 115 600 64V222Z"
            />
            <path d="M302 215Q387 198 425 184T484 163Q504 161 510 153T547 137L600 106V233Z" />
          </g>
          <path
            d="M51 219Q186 213 270 218L73 222M449 232L599 226V230M188 313L289 311L208 315M383 353L565 347L481 352M86 259L238 254L172 258"
            opacity=".25"
          />
          <path d="M262 78q9 0 14 6 5-10 21-11-16 4-20 15ZM232 92q8-1 12 4 5-7 12-6-8 3-12 9Z" />
        </>
      )}
      <g fill="none" stroke="currentColor">
        <path strokeWidth="3" d="M297 261c-52 23 153 26 141 4M338 242c42-5 95 0 104 7" />
        <path d="M312 233c74-22 212 10 128 30M284 280c27 18 96 18 128 14M361 318q55 7 103-9" />
      </g>
      <path d="M330 262c12-23 47-11 62-34l-1-15 8 11 13 2c-23 2-20 22-56 34l-5 7-1-6q-14 5-20 1" />
      <circle cx="338" cy="258" r="1.7" fill="var(--bg-paper)" />
      <path fill="var(--ochre)" d="M428 308q-10-19-31-14-16 4-22-8l2 9-7 6q15-7 23-4 20 14 35 11" />
    </svg>
  );
}
