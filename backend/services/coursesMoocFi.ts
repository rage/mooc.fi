import axios from "axios"

import { COURSES_BASE_URL, COURSES_HANDOFF_SECRET } from "../config"

/** Whether courses.mooc.fi's address and the secret shared with it are both set. */
export const isCoursesMoocFiConfigured = () =>
  Boolean(COURSES_BASE_URL && COURSES_HANDOFF_SECRET)

/** Absolute courses.mooc.fi URL of `path`. */
export const coursesMoocFiUrl = (path: string) =>
  new URL(path, COURSES_BASE_URL).href

/**
 * POSTs `body` to one of courses.mooc.fi's mooc.fi-facing endpoints with the shared secret, not
 * following redirects. Check {@link isCoursesMoocFiConfigured} first. A rejection is an axios
 * error carrying the secret, so log it only through `requestErrorLogFields`.
 */
export const postToCoursesMoocFi = <ResponseData>(
  path: string,
  body: unknown,
  { timeoutMs }: { timeoutMs: number },
) =>
  axios.post<ResponseData>(coursesMoocFiUrl(path), body, {
    headers: { Authorization: `Bearer ${COURSES_HANDOFF_SECRET}` },
    timeout: timeoutMs,
    maxRedirects: 0,
  })
