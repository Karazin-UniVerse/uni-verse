import React from 'react';
import styles from './JinxGraffitiBackdrop.module.scss';

export type JinxGraffitiQuotes = {
  rulesLine1: string;
  rulesLine2: string;
  jinxLine1: string;
  jinxLine2: string;
  crazyLine1: string;
  crazyLine2: string;
  standStillLine1: string;
  standStillLine2: string;
  sayHelloLine1: string;
  sayHelloLine2: string;
};

const DEFAULT_QUOTES: JinxGraffitiQuotes = {
  rulesLine1: 'RULES ARE MADE',
  rulesLine2: 'TO BE BROKEN...',
  jinxLine1: 'JINX?',
  jinxLine2: 'STANDS FOR JINX!',
  crazyLine1: "I'M CRAZY!",
  crazyLine2: "GOT A DOCTOR'S NOTE.",
  standStillLine1: 'STAND STILL!',
  standStillLine2: "I'M TRYING TO SHOOT YOU!",
  sayHelloLine1: 'SAY HELLO',
  sayHelloLine2: 'TO MY FRIENDS!',
};

type JinxGraffitiBackdropProps = {
  quotes?: JinxGraffitiQuotes;
};

export const JinxGraffitiBackdrop = ({
  quotes = DEFAULT_QUOTES,
}: JinxGraffitiBackdropProps): React.ReactElement => {
  return (
    <div className={styles.backdrop} aria-hidden="true">
      <svg
        className={styles.svg}
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
      >
        <text
          x="640"
          y="82"
          fontSize="30"
          className={styles.quoteBlue}
          transform="rotate(-5 640 82)"
        >
          <tspan x="640" dy="0">
            {quotes.rulesLine1}
          </tspan>
          <tspan x="662" dy="34">
            {quotes.rulesLine2}
          </tspan>
        </text>
        <text
          x="64"
          y="286"
          fontSize="24"
          className={styles.quoteLime}
          transform="rotate(-7 64 286)"
        >
          <tspan x="64" dy="0">
            {quotes.jinxLine1}
          </tspan>
          <tspan x="78" dy="28">
            {quotes.jinxLine2}
          </tspan>
        </text>
        <text
          x="1265"
          y="474"
          fontSize="22"
          className={styles.quotePink}
          transform="rotate(5 1265 474)"
        >
          <tspan x="1265" dy="0">
            {quotes.crazyLine1}
          </tspan>
          <tspan x="1240" dy="26">
            {quotes.crazyLine2}
          </tspan>
        </text>
        <text
          x="268"
          y="714"
          fontSize="22"
          className={styles.quoteBlue}
          transform="rotate(-4 268 714)"
        >
          <tspan x="268" dy="0">
            {quotes.standStillLine1}
          </tspan>
          <tspan x="254" dy="26">
            {quotes.standStillLine2}
          </tspan>
        </text>
        <text
          x="1245"
          y="598"
          fontSize="22"
          className={styles.quoteViolet}
          transform="rotate(6 1245 598)"
        >
          <tspan x="1245" dy="0">
            {quotes.sayHelloLine1}
          </tspan>
          <tspan x="1230" dy="26">
            {quotes.sayHelloLine2}
          </tspan>
        </text>
      </svg>
    </div>
  );
};
