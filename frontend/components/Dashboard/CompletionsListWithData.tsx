import { List } from "@mui/material"

import CompletionCard from "./CompletionCard"
import CompletionPaginator from "./CompletionPaginator"

import { CompletionsQueryConnectionFieldsFragment } from "/graphql/generated"

interface CompletionsListWithDataProps {
  completions: CompletionsQueryConnectionFieldsFragment["edges"][number]["node"][]
  showCreditRegistrationStatus: boolean
  onLoadMore: () => void
  onGoBack: () => void
  hasPrevious: boolean
  hasNext: boolean
}

const CompletionsListWithData = (props: CompletionsListWithDataProps) => {
  const {
    completions,
    showCreditRegistrationStatus,
    onLoadMore,
    onGoBack,
    hasPrevious,
    hasNext,
  } = props
  return (
    <>
      <List>
        {completions.map((completer) => (
          <CompletionCard
            completer={completer}
            showCreditRegistrationStatus={showCreditRegistrationStatus}
            key={completer.id}
          />
        ))}
      </List>
      <CompletionPaginator
        getNext={onLoadMore}
        getPrevious={onGoBack}
        hasPrevious={hasPrevious}
        hasNext={hasNext}
      />
    </>
  )
}

export default CompletionsListWithData
