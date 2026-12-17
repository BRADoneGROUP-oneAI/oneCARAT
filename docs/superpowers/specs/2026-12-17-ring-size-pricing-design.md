# Ring size pricing: design

Date: 2026-12-17
Status: approved by the user on 2026-12-17. Small change.

## What and why

Bigger ring sizes cost more. The user's rule: price = base price + (size − 5) × ₹400, for sizes 5 to 18, on ring products only. Today this would mean typing a different "Other charges" value into every size of every ring, which is slow and easy to get wrong.

## Approaches

- **A. A size rule on the product page (chosen by the user).** Pick the size option, a starting size and an amount per size. Applies only to products where it is filled in, which is how "rings only" is handled.
- B. A free formula box such as `(size - 5) * 400`. More flexible, but a typo can misprice every variant without warning. Not chosen.
- C. One store-wide rule for every product of type "Ring". Less work per product, but every ring gets the same steps and it relies on product types being set. Not chosen. Can be added later on top of A.

## Design

**On the product page**, a "Size pricing" section:

```
Size pricing
  Size option:     [Ring size ▾]   (the product's own options; one named "size" is picked first)
  Starting size:   [5]
  Add per size:    [400] INR
  Smaller sizes:   (•) Same price as the starting size   ( ) Lower the price
```

Leaving "Add per size" blank turns the rule off for that product.

**Each variant's size** is read from its option value in Shopify (for example "7" or "7.5") every time its price is worked out. It is never stored in the app, so it cannot go out of date, and copying details from size 5 to size 9 never copies the size. (Our call: the update already reads each variant from Shopify, so this costs no extra calls.)

**Charge** = (size − starting size) × amount per size. Half sizes work: 6.5 adds ₹600.

**Our calls (correct any of them):**
- The amount is what the customer sees, GST included. The app adds it after markup, takes GST out of it, and puts that GST in the GST line, so each size step is exactly ₹400 on the store and the breakup still adds up. Markup does not apply to it.
- Sizes below the starting size: a choice on the product page (user's decision, 2026-12-17). "Same price as the starting size" (default) gives them no charge; "Lower the price" takes the amount off for each size below. A lowered price still has to stay above zero, or the variant is reported as a problem.
- A size that is not a number (for example "Custom") is not priced: the variant is reported as a problem and keeps its current price, so it is never sold without the size charge.
- The price breakup on the store shows a "Size charge" row.
- Compare-at price and lowest selling price include the size charge.
- Excel export and import get "Size option", "Starting size", "Add per size" and "Smaller sizes" columns, read per product.

## Not doing

- Different steps for different size ranges (that would be approach B).
- Store-wide rules by product type (approach C).
- Size-based metal weight.

## Done when

- A ring with sizes 5 to 18, starting size 5 and ₹400 per size, gets prices exactly ₹400 apart on the store, and its breakup adds up.
- Products without a rule are priced exactly as before (existing tests still pass).
- Tests cover half sizes, sizes below the start, a non-number size, and copying details between sizes.
