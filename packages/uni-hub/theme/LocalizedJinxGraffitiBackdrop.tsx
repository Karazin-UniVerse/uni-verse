'use client';

import React from 'react';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { JinxGraffitiBackdrop } from './JinxGraffitiBackdrop';

export const LocalizedJinxGraffitiBackdrop = (): React.ReactElement => {
  const { formatMessage } = useLanguage();

  return (
    <JinxGraffitiBackdrop
      quotes={{
        rulesLine1: formatMessage('theme.jinxQuoteRulesLine1'),
        rulesLine2: formatMessage('theme.jinxQuoteRulesLine2'),
        jinxLine1: formatMessage('theme.jinxQuoteJinxLine1'),
        jinxLine2: formatMessage('theme.jinxQuoteJinxLine2'),
        crazyLine1: formatMessage('theme.jinxQuoteCrazyLine1'),
        crazyLine2: formatMessage('theme.jinxQuoteCrazyLine2'),
        standStillLine1: formatMessage('theme.jinxQuoteStandStillLine1'),
        standStillLine2: formatMessage('theme.jinxQuoteStandStillLine2'),
        sayHelloLine1: formatMessage('theme.jinxQuoteSayHelloLine1'),
        sayHelloLine2: formatMessage('theme.jinxQuoteSayHelloLine2'),
      }}
    />
  );
};
