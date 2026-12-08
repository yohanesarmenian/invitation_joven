"use client";

import * as React from "react";
import { Label as LabelPrimitive } from "radix-ui";

// No layout utilities: labels wrap or sit beside controls in many legacy layouts,
// so display/gap/typography stay with the surrounding CSS.
function Label(props: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root data-slot="label" {...props} />;
}

export { Label };
