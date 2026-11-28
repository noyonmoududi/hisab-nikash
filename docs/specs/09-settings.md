# 09 Settings & options

Settings holds preferences and the option lists every form uses: expense categories, payment methods and people. Changes save immediately.

## General preferences

| Setting | Control | Values | Default | Used by |
| --- | --- | --- | --- | --- |
| Currency symbol | Input, max 4 chars | any; blank → ৳ | ৳ | `formatMoney`, labels |
| Number format | Select | LAKH (1,00,000) / INTL (100,000) | LAKH | `formatMoney`, chart axes (L/Cr or M) |
| Default payment method | Select | any method | Cash | new expense, debt, payment, savings forms; AI fallback |
| Budget warning at | Select | 60, 70, 75, 80, 85, 90, 95% | 80 | budget amber state |
| AI replies in | Select | English / বাংলা | English | AI prompts |

Each control saves on change (text debounced 500 ms) and toasts "Setting saved".

## Option lists

| ID | Requirement |
| --- | --- |
| FR-9.1 | Categories: rows with colour picker, name, usage ("n expenses" / "unused"), rename, delete. Add row: colour + name. Header shows count |
| FR-9.2 | Payment methods: rows with a dot (accent for default), name, Default badge, usage across expenses, debts, payments, goal entries, rename, delete. Add row: name |
| FR-9.3 | People & lenders: every `Person`, sorted; usage "n records" / "unused"; rename, delete. Add row: name |
| FR-9.4 | Duplicates rejected case-insensitively ("“X” already exists"); "Loan interest" and "All spending" are reserved category names |
| FR-9.5 | Rename dialog: "The new name shows everywhere “X” is used." |
| FR-9.6 | Deleting an unused category or method confirms and deletes. A used one opens "Move to" (default Other, or the default method) and moves records first |
| FR-9.7 | The last category or method cannot be deleted |
| FR-9.8 | A person used on any debt cannot be deleted; menu item disabled with "Used on n records", rename offered |
| FR-9.9 | Data section (backup, restore, example data, delete all) per spec 10 |

## Rename and delete effects

| Action | Database effect |
| --- | --- |
| Rename category / method / person | `UPDATE` one row |
| Recolour category | `UPDATE Category.color` |
| Delete unused | `DELETE` (FK Restrict guarantees unused) |
| Delete used category → target | One transaction: move expenses; move budget to target or delete it if target has one; delete category |
| Delete used method → target | One transaction: update `methodId` on expenses, debts, payments, goal entries; move `defaultMethodId` if it matched; delete method |
| Delete used person | Not allowed |

## UI, data & API

| Item | Details |
| --- | --- |
| Route | `/settings`: `Card`s for General, Expense categories, Payment methods, People & lenders, Data |
| Components | `Form` with `Input`/`Select` saved on change; list rows with `Input type=color`, usage, `DropdownMenu` (Rename, Delete); inline add row; `Dialog` for rename and "Move to" |
| Models | `UserSettings`, `Category { name, color, sortOrder }`, `PaymentMethod { name, sortOrder }`, `Person { name }`; names unique per user case-insensitively (`lower(name)` index) |
| Actions | `updateSettings(partial)`, `createCategory`, `renameCategory`, `recolorCategory`, `deleteCategory(id, moveToId?)`, `createMethod`, `renameMethod`, `deleteMethod(id, moveToId?)`, `createPerson`, `renamePerson`, `deletePerson` |
| Validation | Names 1–30 chars (people 60), trimmed, inner spaces collapsed; colour `#RRGGBB`; `alertPct` ∈ {60,70,75,80,85,90,95}; currency 1–4 chars |
| Revalidates | `revalidatePath('/', 'layout')` |

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-9.1 | — | Add category "Pets" | Appears last; available in the expense form |
| AT-9.2 | Food used by 77 expenses | Rename to "Food & Dining" | All 77 show the new name; one row updated |
| AT-9.3 | Transport used, has a budget | Delete → move to Other | Expenses moved; budget moved or dropped |
| AT-9.4 | — | Default method → bKash | New expense dialog pre-selects bKash |
| AT-9.5 | — | Number format → international | ৳1,00,000 shows as ৳100,000; axes use k/M |
| AT-9.6 | "food" exists | Add "Food" | Rejected: already exists |
