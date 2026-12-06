import { Field, Input, Select } from "@/components/ui/field";
import { servicesText as S } from "@/lib/i18n/messages/services";
import { paramName } from "@/lib/services/param-form";
import type { ParamField, ParamSchema } from "@/lib/services/params";

const P = S.params;

// Local hours of a time field: 07:00-24:00 in its step (30 min by default;
// 24:00 is midnight, the end of the robots' working day).
function times(step: number): string[] {
  const out: string[] = [];
  for (let m = 7 * 60; m <= 24 * 60; m += step)
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return out;
}

function Control({ field, minDate }: { field: ParamField; minDate?: string }) {
  const name = paramName(field.key);
  const id = `s-${name}`;
  switch (field.type) {
    case "number":
      return (
        <Input
          id={id}
          name={name}
          type="number"
          inputMode="decimal"
          min={field.min}
          max={field.max}
          step={field.step ?? "any"}
          required={!field.optional}
        />
      );
    case "choice":
      return (
        <Select id={id} name={name} required={!field.optional} defaultValue="">
          <option value="" disabled={!field.optional}>
            {field.optional ? P.optional : "—"}
          </option>
          {(field.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      );
    case "date":
      return <Input id={id} name={name} type="date" min={minDate} required={!field.optional} />;
    case "time":
      return (
        <Select id={id} name={name} required={!field.optional} defaultValue="">
          <option value="" disabled>
            —
          </option>
          {times(field.step ?? 30).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      );
    case "row_list":
      return <Input id={id} name={name} type="text" inputMode="numeric" autoComplete="off" />;
    default:
      return (
        <Input
          id={id}
          name={name}
          type="text"
          maxLength={field.max_length ?? 200}
          required={!field.optional}
        />
      );
  }
}

// The service's own fields, made from its schema (orchados.params/1). The
// server checks them again.
export function ParamFields({ schema, minDate }: { schema: ParamSchema; minDate?: string }) {
  if (schema.fields.length === 0) return null;
  return (
    <fieldset data-testid="service-request-params">
      <legend>{P.title}</legend>
      {schema.fields.map((f) => {
        const hint = [f.help, f.type === "row_list" ? P.rowsHint : null].filter(Boolean).join(" ");
        return (
          <Field
            key={f.key}
            id={`s-${paramName(f.key)}`}
            label={f.unit ? `${f.label} (${f.unit})` : f.label}
            hint={hint || undefined}
            optional={f.optional ? P.optional : undefined}
          >
            <Control field={f} minDate={minDate} />
          </Field>
        );
      })}
    </fieldset>
  );
}
