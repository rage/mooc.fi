import { styled } from "@mui/material/styles"

import { useTranslator } from "/hooks/useTranslator"
import UsersTranslations from "/translations/users"
import { formatDateTime } from "/util/dataFormatFunctions"

import {
  CompletionCreditRegistrationStatusFieldsFragment,
  CreditRegistrationHandler,
  CreditRegistrationStep,
} from "/graphql/generated"

/** What admins are shown about a completion's credit registration. */
export type CreditRegistrationStatus = NonNullable<
  CompletionCreditRegistrationStatusFieldsFragment["credit_registration_status"]
>
type CodeStatus = CreditRegistrationStatus["codes"][number]

const stepLabelKeys = {
  waiting_for_student_number: "creditRegistrationWaitingForStudentNumber",
  looking_for_enrolment: "creditRegistrationLookingForEnrolment",
  waiting_for_enrolment: "creditRegistrationWaitingForEnrolment",
  sending: "creditRegistrationSending",
  waiting_for_assessment_item: "creditRegistrationSent",
  waiting_for_course_unit: "creditRegistrationSent",
  registered: "creditRegistrationRegistered",
  already_in_sisu: "creditRegistrationAlreadyInSisu",
  better_grade_in_sisu: "creditRegistrationBetterGradeInSisu",
  needs_a_person: "creditRegistrationWaitingForSupport",
  answer_unclear: "creditRegistrationWaitingForSupport",
  recorded_wrongly: "creditRegistrationWaitingForSupport",
  held_for_course_code: "creditRegistrationWaitingForSupport",
  course_not_registrable_yet: "creditRegistrationWaitingForSupport",
  not_registering: "creditRegistrationNotRegistering",
  no_longer_registrable: "creditRegistrationNotRegistering",
} as const satisfies Record<CreditRegistrationStep, string>

// Spans only: the completions list renders this inside a <p>.
const Lines = styled("span")`
  display: block;
  font-size: 0.875rem;
  line-height: 1.43;
  color: ${({ theme }) => theme.palette.text.secondary};
`

const Line = styled("span")`
  display: block;
`

const CodeLine = styled("span")`
  display: grid;
  grid-template-columns: 6.5rem 1fr;
`

const Code = styled("span")`
  font-weight: 600;
`

const OpenLink = styled("a")`
  margin-left: 0.75rem;
  white-space: nowrap;
`

interface CreditRegistrationStatusLinesProps {
  status: CreditRegistrationStatus
  className?: string
}

/** Admin-only lines on who registers a completion's credits and, for courses.mooc.fi, how far it has got. */
function CreditRegistrationStatusLines({
  status,
  className,
}: CreditRegistrationStatusLinesProps) {
  const t = useTranslator(UsersTranslations)

  if (status.handled_by === CreditRegistrationHandler.MOOC_FI) {
    return (
      <Lines className={className}>
        <Line>{t("creditRegistrationThroughMoocFi")}</Line>
      </Lines>
    )
  }

  const codeLabel = (code: CodeStatus) => {
    if (code.waits_for_course_code) {
      return t("creditRegistrationWaitsFor", {
        code: code.waits_for_course_code,
      })
    }
    // courses.mooc.fi reported a step mooc.fi doesn't know.
    if (!code.step) {
      return t("creditRegistrationLookupFailed")
    }
    return t(stepLabelKeys[code.step], {
      date: formatDateTime(status.opened_at),
    })
  }

  return (
    <Lines className={className}>
      <Line>{t("creditRegistrationThroughCourses")}</Line>
      {status.lookup_failed && (
        <Line>{t("creditRegistrationLookupFailed")}</Line>
      )}
      {status.not_started && <Line>{t("creditRegistrationNotStarted")}</Line>}
      {status.codes.map((code) => (
        <CodeLine key={code.course_code}>
          <Code>{code.course_code}</Code>
          <span>
            {codeLabel(code)}
            {code.url && (
              <OpenLink href={code.url} target="_blank" rel="noopener">
                {t("creditRegistrationOpenOnCourses")}
              </OpenLink>
            )}
          </span>
        </CodeLine>
      ))}
    </Lines>
  )
}

export default CreditRegistrationStatusLines
