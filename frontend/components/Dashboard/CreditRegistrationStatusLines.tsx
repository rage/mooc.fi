import { styled } from "@mui/material/styles"

import { useTranslator } from "/hooks/useTranslator"
import UsersTranslations from "/translations/users"
import { isCompletedAfterCutoff } from "/util/creditRegistrationDelegation"
import { formatDateTime } from "/util/dataFormatFunctions"

import {
  CompletionCreditRegistrationStatusFieldsFragment,
  CreditRegistrationStep,
} from "/graphql/generated"

type CreditRegistrationStatus = NonNullable<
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

interface StatusCompletion {
  completion_date?: string | null
  created_at?: string | null
  eligible_for_ects?: boolean | null
  registered?: boolean | null
  course?: { credit_registration_delegated_at?: string | null } | null
  credit_registration_status?: CreditRegistrationStatus | null
}

/** Whether {@link CreditRegistrationStatusLines} renders anything for `completion`. */
export const hasCreditRegistrationStatusLines = (
  completion: StatusCompletion,
) =>
  Boolean(
    completion.eligible_for_ects &&
    completion.course?.credit_registration_delegated_at,
  )

interface CreditRegistrationStatusLinesProps {
  completion: StatusCompletion
  className?: string
}

/**
 * Admin-only lines on who registers a completion's credits and, for courses.mooc.fi, how far it
 * has got. Renders nothing on courses without a cutoff and on completions not eligible for credits.
 */
function CreditRegistrationStatusLines({
  completion,
  className,
}: CreditRegistrationStatusLinesProps) {
  const t = useTranslator(UsersTranslations)

  if (!hasCreditRegistrationStatusLines(completion)) {
    return null
  }

  if (!isCompletedAfterCutoff(completion)) {
    return (
      <Lines className={className}>
        <Line>{t("creditRegistrationThroughMoocFi")}</Line>
      </Lines>
    )
  }

  const status = completion.credit_registration_status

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
      date: formatDateTime(status?.opened_at),
    })
  }

  return (
    <Lines className={className}>
      <Line>{t("creditRegistrationThroughCourses")}</Line>
      {!status && <Line>{t("creditRegistrationLookupFailed")}</Line>}
      {status && !status.started && !completion.registered && (
        <Line>{t("creditRegistrationNotStarted")}</Line>
      )}
      {status?.codes.map((code) => (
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
