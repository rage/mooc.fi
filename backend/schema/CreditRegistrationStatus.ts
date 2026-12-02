import { enumType, objectType } from "nexus"

import { CREDIT_REGISTRATION_STEPS } from "../services/creditRegistrationStatuses"

export const CreditRegistrationStep = enumType({
  name: "CreditRegistrationStep",
  description: "A step on courses.mooc.fi's credit registration timeline.",
  members: [...CREDIT_REGISTRATION_STEPS],
})

export const CreditRegistrationCodeStatus = objectType({
  name: "CreditRegistrationCodeStatus",
  description:
    "Where courses.mooc.fi is with one Sisu course code of a completion.",
  definition(t) {
    t.nonNull.string("course_code")
    t.field("step", {
      type: "CreditRegistrationStep",
      description:
        "Null when courses.mooc.fi reports a step mooc.fi doesn't know.",
    })
    t.string("waits_for_course_code", {
      description:
        "The code that must be registered first; set only while this one waits for it, whatever `step` says.",
    })
    t.string("url", {
      description:
        "courses.mooc.fi's admin page of the registration; null until it has one.",
    })
  },
})

export const CreditRegistrationHandler = enumType({
  name: "CreditRegistrationHandler",
  description: "Who registers a completion's credits.",
  members: ["MOOC_FI", "COURSES_MOOC_FI"],
})

export const CreditRegistrationStatus = objectType({
  name: "CreditRegistrationStatus",
  description:
    "Who registers a completion's credits and, for courses.mooc.fi, how far it has got.",
  definition(t) {
    t.nonNull.field("handled_by", { type: "CreditRegistrationHandler" })
    t.nonNull.boolean("lookup_failed", {
      description: "courses.mooc.fi could not be asked right now.",
    })
    t.nonNull.boolean("not_started", {
      description:
        "The student has not started the registration on courses.mooc.fi.",
    })
    t.datetime("opened_at", {
      description: "When the student first opened the registration.",
    })
    t.nonNull.list.nonNull.field("codes", {
      type: "CreditRegistrationCodeStatus",
      description:
        "Lowest tier first. Leaves out codes already registered on mooc.fi.",
    })
  },
})
