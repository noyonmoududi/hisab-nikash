/**
 * Shared props for every date-picker `Calendar`: month and year dropdowns in the caption so a
 * far-off date (an old expense, a loan's start, a goal's target) is two taps away instead of
 * many arrow clicks. Range: 2000-01 (the oldest month analytics can show, spec 07) to 30 years
 * ahead, enough for long loan terms and savings targets.
 */
export const CALENDAR_START_MONTH = new Date(2000, 0, 1);
export const CALENDAR_YEARS_AHEAD = 30;

export const calendarDropdownProps = {
  captionLayout: "dropdown",
  startMonth: CALENDAR_START_MONTH,
  endMonth: new Date(new Date().getFullYear() + CALENDAR_YEARS_AHEAD, 11, 1),
} as const;
