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

export const CreditRegistrationStatus = objectType({
  name: "CreditRegistrationStatus",
  description:
    "How far courses.mooc.fi has got with registering a completion's credits.",
  definition(t) {
    t.nonNull.boolean("started", {
      description:
        "Whether the student has opened the registration on courses.mooc.fi. Also false when mooc.fi already has the whole completion registered and courses.mooc.fi was not asked.",
    })
    t.datetime("opened_at")
    t.nonNull.list.nonNull.field("codes", {
      type: "CreditRegistrationCodeStatus",
      description:
        "Lowest tier first. Leaves out codes already registered on mooc.fi.",
    })
  },
})
