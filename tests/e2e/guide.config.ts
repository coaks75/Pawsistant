/** Config for the guide image capture (see guide.capture.ts). */
import baseConfig from './playwright.config';

export default {
  ...baseConfig,
  testDir: '.',
  testMatch: 'guide.capture.ts',
  // The time zone of the test Home Assistant, so each picture shows the same clock.
  use: { ...baseConfig.use, timezoneId: 'America/New_York' },
};
