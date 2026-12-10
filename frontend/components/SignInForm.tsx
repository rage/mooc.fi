import { useEffect, useRef, useState } from "react"

import { useRouter } from "next/router"

import { useApolloClient } from "@apollo/client/react"
import { PropsOf } from "@emotion/react"
import {
  FormControl,
  FormHelperText,
  Input,
  InputLabel,
  Link,
} from "@mui/material"
import { styled } from "@mui/material/styles"

import { FormSubmitButton as SubmitButton } from "/components/Buttons/FormSubmitButton"
import { useLoginStateContext } from "/contexts/LoginStateContext"
import { useTranslator } from "/hooks/useTranslator"
import { signIn } from "/lib/authentication"
import { coursesPageUrl } from "/lib/coursesBaseUrl"
import { SignInError } from "/lib/signInError"
import CommonTranslations from "/translations/common"

const StyledForm = styled("form")`
  padding: 1em;
`

const FAILURE_MESSAGES = {
  invalidCredentials: "loginFailedError",
  unavailable: "loginUnavailableError",
  unexpected: "loginUnexpectedError",
} as const

function SignIn(props?: PropsOf<typeof StyledForm>) {
  const { logInOrOut } = useLoginStateContext()
  const t = useTranslator(CommonTranslations)
  const { locale } = useRouter()
  const apollo = useApolloClient()
  const [password, setPassword] = useState("")
  const [email, setEmail] = useState("")
  const [failure, setFailure] = useState<keyof typeof FAILURE_MESSAGES | null>(
    null,
  )
  const [submitting, setSubmitting] = useState(false)
  const error = failure !== null

  const emailFieldRef = useRef<HTMLInputElement>(null)
  const passwordFieldRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const inputFieldSetter = () => {
      if (password == "" && passwordFieldRef?.current?.value) {
        setPassword(passwordFieldRef.current.value)
      }
      if (email == "" && emailFieldRef?.current?.value) {
        setEmail(emailFieldRef.current.value)
      }
    }
    const timeouts = [
      setTimeout(inputFieldSetter, 10),
      setTimeout(inputFieldSetter, 1000),
      setTimeout(inputFieldSetter, 5000),
    ]

    return () => timeouts.forEach((t) => t && clearTimeout(t))
  }, [])

  return (
    <StyledForm {...props}>
      <FormControl required fullWidth error={error}>
        <InputLabel htmlFor="email">{t("username")}</InputLabel>
        <Input
          id="email"
          name="email"
          inputRef={emailFieldRef}
          autoComplete="nope"
          onChange={(o) => {
            setEmail(o.target.value)
            setFailure(null)
          }}
        />
      </FormControl>
      <FormControl margin="normal" required fullWidth error={error}>
        <InputLabel htmlFor="password">{t("password")}</InputLabel>
        <Input
          name="password"
          type="password"
          id="password"
          inputRef={passwordFieldRef}
          autoComplete="nope"
          onChange={(o) => {
            setPassword(o.target.value)
            setFailure(null)
          }}
        />
        <FormHelperText error={error} role="alert">
          {failure && t(FAILURE_MESSAGES[failure])}
        </FormHelperText>
      </FormControl>

      <SubmitButton
        type="submit"
        data-testid="login-button"
        variant="contained"
        color="secondary"
        fullWidth
        disabled={submitting || email.trim() === "" || password.trim() === ""}
        onClick={async (e: any) => {
          // TODO: typing
          e.preventDefault()
          setFailure(null)
          setSubmitting(true)
          try {
            await signIn({ email, password, shallow: false }, apollo)
            try {
              await logInOrOut()
            } catch (e) {
              console.error("Login in or out failed")
            }
          } catch (error) {
            console.error("Login failed due to this error: ", error)
            setFailure(
              error instanceof SignInError ? error.failure : "unexpected",
            )
          } finally {
            setSubmitting(false)
          }
        }}
      >
        {t("login")}
      </SubmitButton>
      <Link
        href={coursesPageUrl("/reset-password", locale)}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t("forgottenpw")}
      </Link>
    </StyledForm>
  )
}

export default SignIn
