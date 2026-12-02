import { Typography } from "@mui/material"
import { styled } from "@mui/material/styles"

import { RegularContainer as Container } from "/components/Container"
import { CreditRegistrationStatus } from "/components/Dashboard/CreditRegistrationStatusLines"
import { CompletionListItem } from "/components/Home/Completions"
import { useTranslator } from "/hooks/useTranslator"
import ProfileTranslations from "/translations/profile"
import { completionHasCourse } from "/util/guards"

import { CompletionDetailedFieldsWithCourseFragment } from "/graphql/generated"

export interface CompletionsProps {
  completions?: CompletionDetailedFieldsWithCourseFragment[] | null
  /** Admins only, by completion id; leave out on the student's own pages. */
  creditRegistrationStatuses?: Map<string, CreditRegistrationStatus>
}

const Title = styled(Typography)`
  font-family: var(--header-font), sans-serif !important;
  margin: 2rem 0 1rem;
  @media (min-width: 320px) {
    font-size: 46px;
  }
  @media (min-width: 600px) {
    margin-top: 7rem;
    font-size: 56px;
  }
  @media (min-width: 960px) {
    font-size: 72px;
  }
` as typeof Typography

const CompletionsContainer = styled(Container)`
  width: 100%;
  max-width: 900px;
`

export const Completions = ({
  completions,
  creditRegistrationStatuses,
}: CompletionsProps) => {
  const t = useTranslator(ProfileTranslations)

  return (
    <section>
      <Title component="h1" variant="h2" align="center">
        {t("completionsTitle")}
      </Title>

      <CompletionsContainer>
        {completions?.filter(completionHasCourse).map((completion) => (
          <CompletionListItem
            key={completion.id}
            course={completion.course}
            completion={completion}
            creditRegistrationStatus={creditRegistrationStatuses?.get(
              completion.id,
            )}
          />
        ))}
        {!(completions?.length ?? 0) && (
          <Typography sx={{ textAlign: "center" }} variant="body2">
            {t("nocompletionsText")}
          </Typography>
        )}
      </CompletionsContainer>
    </section>
  )
}
