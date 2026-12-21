import { useId } from "react";

/** Stopwatch geometry and dial-local glow from the supplied clock reference. */
export function RoundTimerIcon() {
  const id = useId().replace(/:/g, "");
  const blur = `${id}-blur`;
  const outer = `${id}-outer`;
  const inner = `${id}-inner`;
  const box = `${id}-box`;
  return (
    <span className="rounds-timer-icon">
      <svg className="rounds-timer-watch" viewBox="0 0 32 32" aria-hidden="true">
        <defs>
          <filter id={blur} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="0.9" />
          </filter>
          <clipPath id={outer}>
            <ellipse cx="16.04" cy="16.78" rx="13.8" ry="13.2" />
          </clipPath>
          <clipPath id={inner}>
            <ellipse cx="16.03" cy="16.7" rx="6.4" ry="6.45" />
          </clipPath>
          <clipPath id={box}>
            <path d="M0,0 L14,0 L14,16 L0,16z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${outer})`}>
          <g className="rounds-watch-ripple" filter={`url(#${blur})`}>
            <circle
              cx="16.04"
              cy="16.78"
              r="7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
            />
          </g>
        </g>
        <g clipPath={`url(#${inner})`}>
          <g className="rounds-watch-inner">
            <path
              d="M6.5,14.5 C8.281,14.5 9.904,13.563 10.81,12 C11.717,10.469 11.717,8.563 10.81,7 C9.904,5.469 8.281,4.5 6.5,4.5 C4.688,4.5 3.066,5.469 2.16,7 C1.254,8.563 1.254,10.469 2.16,12 C3.066,13.563 4.688,14.5 6.5,14.5z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              transform="matrix(1.289 0 0 1.289 7.6515 4.458)"
            />
          </g>
        </g>
        <g className="rounds-watch-glyph" transform="translate(9.52 7.2)">
          <g clipPath={`url(#${box})`}>
            <path
              fill="currentColor"
              d="M7.25,6.75 C7.25,7.833 7.25,8.917 7.25,10 C7.25,10.438 6.906,10.75 6.5,10.75 C6.062,10.75 5.75,10.438 5.75,10 C5.75,8.917 5.75,7.833 5.75,6.75 C5.75,6.344 6.062,6 6.5,6 C6.906,6 7.25,6.344 7.25,6.75z"
            />
            <path
              fill="currentColor"
              fillRule="evenodd"
              d="M4,0.75 C4,0.344 4.312,0 4.75,0 C5.917,0 7.083,0 8.25,0 C8.656,0 9,0.344 9,0.75 C9,1.188 8.656,1.5 8.25,1.5 C7.917,1.5 7.583,1.5 7.25,1.5 C7.25,2.021 7.25,2.539 7.25,3.06 C8.594,3.216 9.811,3.785 10.78,4.66 C11.093,4.348 11.407,4.032 11.72,3.72 C12.001,3.439 12.469,3.439 12.75,3.72 C13.062,4.032 13.062,4.499 12.75,4.78 C12.427,5.103 12.103,5.427 11.78,5.75 C12.53,6.813 13,8.125 13,9.5 C13,13.094 10.062,16 6.5,16 C2.906,16 0,13.094 0,9.5 C0,6.187 2.5,3.435 5.75,3.06 C5.75,2.539 5.75,2.021 5.75,1.5 C5.417,1.5 5.083,1.5 4.75,1.5 C4.312,1.5 4,1.188 4,0.75z M6.5,14.5 C8.281,14.5 9.904,13.563 10.81,12 C11.717,10.469 11.717,8.563 10.81,7 C9.904,5.469 8.281,4.5 6.5,4.5 C4.688,4.5 3.066,5.469 2.16,7 C1.254,8.563 1.254,10.469 2.16,12 C3.066,13.563 4.688,14.5 6.5,14.5z M7.25,6.75 C7.25,7.833 7.25,8.917 7.25,10 C7.25,10.438 6.906,10.75 6.5,10.75 C6.062,10.75 5.75,10.438 5.75,10 C5.75,8.917 5.75,7.833 5.75,6.75 C5.75,6.344 6.062,6 6.5,6 C6.906,6 7.25,6.344 7.25,6.75z"
            />
          </g>
        </g>
      </svg>
    </span>
  );
}
