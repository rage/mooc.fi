import { useMemo } from "react"

import { generateNextSeo } from "next-seo/pages"
import Head from "next/head"

import { useQuery } from "@apollo/client/react"

import Container from "/components/Container"
import { CreditRegistrationStatus } from "/components/Dashboard/CreditRegistrationStatusLines"
import ExternalUserLinks from "/components/Dashboard/Users/ExternalUserLinks"
import { Completions } from "/components/Home/Completions"
import ModifiableErrorMessage from "/components/ModifiableErrorMessage"
import Spinner from "/components/Spinner"
import { useBreadcrumbs } from "/hooks/useBreadcrumbs"
import useIsOld from "/hooks/useIsOld"
import { useQueryParameter } from "/hooks/useQueryParameter"
import withAdmin from "/lib/with-admin"

import {
  UserCompletionCreditRegistrationStatusesDocument,
  UserOverviewDocument,
} from "/graphql/generated"

function CompletionsPage() {
  const id = useQueryParameter("id")
  const isOld = useIsOld()
  const baseUrl = isOld ? "/_old" : "/admin"

  const { loading, error, data } = useQuery(UserOverviewDocument, {
    variables: { upstream_id: Number(id) },
  })
  // Separate from UserOverview, which the user overview page also uses, as this asks courses.mooc.fi.
  const { data: statusData } = useQuery(
    UserCompletionCreditRegistrationStatusesDocument,
    { variables: { upstream_id: Number(id) } },
  )
  const creditRegistrationStatuses = useMemo(
    () =>
      new Map<string, CreditRegistrationStatus>(
        (statusData?.user?.completions ?? []).flatMap(
          ({ id: completionId, credit_registration_status }) =>
            credit_registration_status
              ? [[completionId, credit_registration_status]]
              : [],
        ),
      ),
    [statusData],
  )

  useBreadcrumbs([
    {
      translation: "users",
    },
    {
      label: id,
    },
    {
      translation: "userCompletions",
      href: `${baseUrl}/users/${id}/completions`,
    },
  ])

  const completions = data?.user?.completions

  if (error) {
    return (
      <ModifiableErrorMessage
        errorMessage={JSON.stringify(error, undefined, 2)}
      />
    )
  }

  if (loading || !data) {
    return <Spinner />
  }

  return (
    <>
      <Head>{generateNextSeo({ title: data.user?.full_name ?? id })}</Head>
      <Container>
        {data.user && (
          <ExternalUserLinks
            upstreamId={data.user.upstream_id}
            sx={{ my: 2 }}
          />
        )}
        <Completions
          completions={completions}
          creditRegistrationStatuses={creditRegistrationStatuses}
        />
      </Container>
    </>
  )
}

CompletionsPage.displayName = "CompletionsPage"

export default withAdmin(CompletionsPage)
