# Migrate from `graphql-shield`

GraphQL Guard 1.x is a fork of `graphql-shield@7.x` (based on `7.6.5`, the latest 7.x release). Rules, caching, logic rules and fallbacks work as before. GraphQL Guard no longer depends on `graphql-middleware`: `guard` takes your schema and returns a guarded one. Most projects only need to update the package name, replace `shield` and `applyMiddleware` with `guard`, and check the requirements below.

This guide has two parts:

- **[API Changes](#api-changes)**: code you need to change.
- **[Behavioral Changes](#behavioral-changes)**: the same code behaves differently, mostly where graphql-shield let a request through by mistake.

For the graphql-shield issues that GraphQL Guard fixes or answers in its docs, see [#46](https://github.com/marklai1998/graphql-guard/issues/46).

Contents:

- [Requirements](#requirements)
- [API Changes](#api-changes)
  - [Update Import](#update-import)
  - [Replace `shield` and `applyMiddleware` with `guard`](#replace-shield-and-applymiddleware-with-guard)
  - [Rename Types](#rename-types)
  - [`fallbackError` Accepts `null`](#fallbackerror-accepts-null)
  - [`inputRule` Removed](#inputrule-removed)
  - [Resolver Errors Pass Through](#resolver-errors-pass-through)
  - [Fragments Removed](#fragments-removed)
  - [Package Entry Points](#package-entry-points)
- [Behavioral Changes](#behavioral-changes)
  - [Errors Are `GraphQLError`s](#errors-are-graphqlerrors)
  - [Only graphql-guard Rules Are Accepted](#only-graphql-guard-rules-are-accepted)
  - [Rules on Interfaces, Unions and Introspection Types](#rules-on-interfaces-unions-and-introspection-types)
  - [Logic Rules Need at Least One Rule](#logic-rules-need-at-least-one-rule)
  - [`not` Denies When the Rule Throws](#not-denies-when-the-rule-throws)
  - [`fallbackError` Receives Errors Thrown by Rules](#fallbackerror-receives-errors-thrown-by-rules)
  - [`race` Returns the First Error](#race-returns-the-first-error)
  - [Subscriptions Are Checked on Subscribe](#subscriptions-are-checked-on-subscribe)
  - [Rule Cache](#rule-cache)
  - [Anonymous Rule Names](#anonymous-rule-names)
  - [Validation Error Messages](#validation-error-messages)

## Requirements

- Node.js 22.18 or above. Node.js 20 and earlier 22.x releases are no longer supported
- `graphql` 16.4 or above, or 17. Support for `graphql` 0.11 to 0.13, 14, 15 and 16.0 to 16.3 is removed
- On older versions, use GraphQL Guard 1.x (`npm i graphql-guard@1`). It supports Node.js 20.19+ or 22.12+ and `graphql` 14.4 or above, 15, 16 or 17
- `graphql-middleware` is no longer needed. Remove it unless you use it for other middleware

## API Changes

### Update Import

Replace the package and update every import. Apart from `shield`, which is renamed to `guard`, all exports keep their names: `rule`, `allow`, `deny`, `and`, `or`, `not`, `chain` and `race`. `inputRule` is removed (see [`inputRule` Removed](#inputrule-removed)).

```bash
npm uninstall graphql-shield graphql-middleware
npm i graphql-guard
```

```diff
- import { shield, rule, and, or, not } from 'graphql-shield';
+ import { guard, rule, and, or, not } from 'graphql-guard';
```

### Replace `shield` and `applyMiddleware` with `guard`

`shield(rules, options)` returned a `graphql-middleware` middleware that you applied with `applyMiddleware`. `guard(schema, rules, options)` applies the rules itself and returns a new schema, which you pass to your server as usual. The rule tree and options are the same.

Before

```ts
import { applyMiddleware } from 'graphql-middleware';
import { shield } from 'graphql-shield';

const permissions = shield(
  { Query: { users: isAdmin } },
  { fallbackRule: deny },
);

const schemaWithPermissions = applyMiddleware(schema, permissions);
```

After

```ts
import { guard } from 'graphql-guard';

const schemaWithPermissions = guard(
  schema,
  { Query: { users: isAdmin } },
  { fallbackRule: deny },
);
```

With GraphQL Yoga and `@envelop/graphql-middleware`, guard the schema instead of using the plugin:

```diff
- createYoga({ schema, plugins: [useGraphQLMiddleware([permissions])] });
+ createYoga({ schema: guard(schema, rules) });
```

### Rename Types

The `I` prefix is removed from type names.

- `IRule` => `Rule`
- `IRules` => `Rules`
- `IOptions` => `Options`
- `ShieldRule` => `GuardRule`
- `IRuleFunction` => `RuleFunction`
- `IFallbackErrorMapperType` => `FallbackErrorMapperType`

Before

```ts
import type { IRule, IRules } from 'graphql-shield';

const isAdmin: IRule = rule()(async (parent, args, ctx) => ctx.user.isAdmin);
const permissions: IRules = { Query: { users: isAdmin } };
```

After

```ts
import type { Rule, Rules } from 'graphql-guard';

const isAdmin: Rule = rule()(async (parent, args, ctx) => ctx.user.isAdmin);
const permissions: Rules = { Query: { users: isAdmin } };
```

`rule` now takes optional type parameters for the context, arguments and parent: `rule<Context, Args, Parent>()`. They are new, so existing code needs no change.

### `fallbackError` Accepts `null`

`fallbackError` can be `null`, and a `fallbackError` function can return `null`, so denied fields resolve to `null` without an error. In graphql-shield, `null` worked at runtime but failed type checking. If you cast it (`null as any`, `@ts-expect-error`), remove the cast.

```diff
- guard(schema, rules, { fallbackError: null as any });
+ guard(schema, rules, { fallbackError: null });
```

### `inputRule` Removed

`inputRule` is removed. GraphQL Guard is a rule engine for permissions, not an input validator, and it shouldn't tie your app to a validation library. `yup` and `@types/yup` are no longer installed, and no other validator replaces them.

An input rule is a normal rule that returns an error when validation fails, so you can write it yourself with `rule` and any library. This drop-in replacement keeps your existing Yup schemas working. Install `yup` and import `inputRule` from your own module instead of `graphql-shield`:

```ts
import { GraphQLError } from 'graphql';
import { rule } from 'graphql-guard';
import * as yup from 'yup';

export const inputRule =
  <Context = any>(name?: string) =>
  (
    schema: (y: typeof yup, ctx: Context) => yup.Schema,
    options?: yup.ValidateOptions,
  ) =>
    rule<Context>(name, { cache: 'strict' })(async (_parent, args, ctx) => {
      try {
        await schema(yup, ctx).validate(args, options);
        return true;
      } catch (error) {
        return new GraphQLError((error as Error).message, {
          extensions: { code: 'BAD_USER_INPUT' },
          originalError: error as Error,
        });
      }
    });
```

The same rule with [Zod](https://zod.dev):

```ts
import { GraphQLError } from 'graphql';
import { rule } from 'graphql-guard';
import * as z from 'zod';

export const zodRule = (schema: z.ZodType) =>
  rule({ cache: 'strict' })(async (_parent, args) => {
    const result = await schema.safeParseAsync(args);
    if (result.success) return true;
    return new GraphQLError(result.error.issues[0].message, {
      extensions: { code: 'BAD_USER_INPUT' },
      originalError: result.error,
    });
  });

const isValidSignup = zodRule(
  z.object({
    email: z.email('It has to be an email!'),
    age: z.number().min(18, 'Must be an adult!'),
  }),
);
```

- **Return** the error instead of throwing it. A thrown error is replaced with `fallbackError` (`Not Authorised!`)
- A returned `GraphQLError` keeps its message and `code`, so it survives error masking in servers like GraphQL Yoga
- `new GraphQLError(message, { extensions })` needs `graphql` 17 or a recent 16.x. Older versions ignore the options object, so pass `extensions` as the seventh positional argument there
- `strict` keys `parent` by identity and hashes `args`. graphql-shield hashed `parent` by value, so two parents that differed only in data the hash can't see (`#private` fields, getters, non-enumerable properties) shared a result, and one user could get another's answer. Equal-looking parent objects no longer share a cached result. To validate the same input once across the items of a list, key the cache on `args` only, for example `cache: (_parent, args) => objectHash(args)`

### Resolver Errors Pass Through

The guard only handles errors from its own work: rules and denials. Errors thrown by your resolvers are left alone and reach the client and your server's error handling as they are, on every field, including `allow` ones. graphql-shield replaced them with `fallbackError` (`Not Authorised!`) unless `allowExternalErrors` was set, so a bug in a public field looked like a permission failure and never reached your error logging.

`allowExternalErrors` is removed: its `true` behavior is now the default. To keep graphql-shield's default, set `suppressResolverError`:

```diff
  const guardedSchema = guard(schema, rules, {
-   allowExternalErrors: true,
  });

  // To keep replacing resolver errors with fallbackError:
  const guardedSchema = guard(schema, rules, {
+   suppressResolverError: true,
  });
```

A thrown value that isn't an `Error` (for example, a string) is handled by graphql-js, which turns it into an error. graphql-shield with `allowExternalErrors` returned it from the resolver, so it became field data and reached the client.

Servers that mask unexpected errors, like GraphQL Yoga, still hide resolver errors from the client. Errors created by GraphQL Guard are `GraphQLError`s, so they are not masked.

### Fragments Removed

The `fragment` rule option and `fragmentReplacements` are removed. They existed for `prisma-binding` and `graphql-binding`, which are deprecated. Remove the `fragment` option from your rules.

```diff
- rule({ cache: 'strict', fragment: 'fragment ItemID on Item { id }' })(isOwner);
+ rule({ cache: 'strict' })(isOwner);
```

### Package Entry Points

GraphQL Guard is ESM only. It is built with [tsdown](https://tsdown.dev) and ships `dist/index.mjs` with its type definitions. graphql-shield also shipped a CommonJS build.

- `import` and `require` both work. Every supported Node.js version (22.18+) can `require()` an ES module.
- In TypeScript, use `"moduleResolution": "nodenext"` or `"bundler"`. A CommonJS project with `"module": "nodenext"` needs TypeScript 5.8 or later to import the package; on older versions, set `"type": "module"` in your `package.json`.
- `graphql-guard/package.json` is still exported.

## Behavioral Changes

### Errors Are `GraphQLError`s

Errors created by GraphQL Guard are now `GraphQLError`s with the `FORBIDDEN` code instead of plain `Error`s. This covers `Not Authorised!` (`defaultFallbackError`), a string `fallbackError`, a string returned from a rule and a string passed to `not(rule, error)`.

Servers that hide unexpected errors now show them. With `graphql-shield`, GraphQL Yoga's default error masking turned every denial into `Unexpected error.` If you turned masking off for that reason, you can turn it back on.

A plain `Error` returned from a rule or a custom `fallbackError` is still passed through as is. Return a string or a `GraphQLError` if it should survive error masking.

### Only graphql-guard Rules Are Accepted

Every value in the rule tree, and `fallbackRule`, must be a rule created with graphql-guard (`rule`, `allow`, `deny` or a logic rule). Anything else throws a `ValidationError` that names the field, for example `It seems like Query.users is not a graphql-guard rule.` `ValidationError` is exported, so you can check for it with `instanceof`.

- Rules created with graphql-shield are not accepted. Recreate them with graphql-guard. Mixing the two never worked: graphql-shield rules with a contextual or strict cache always denied the request, because their cache lives on `ctx._shield`
- `graphql-shield` replaced the whole type with the fallback rule when one value wasn't a rule, which let every field of that type through by default. GraphQL Guard throws instead
- Rules are recognised by a brand instead of `instanceof`, so a rule created by another copy of graphql-guard (for example, another package in a monorepo) is accepted
- `fallbackRule` is validated like the rule tree, including duplicate rule names

### Rules on Interfaces, Unions and Introspection Types

`graphql-shield` silently ignored rules on interface and union types, so the fields stayed unprotected. GraphQL Guard throws a `ValidationError` instead. Apply the rules to the object types that implement or belong to them.

Before

```ts
// `Node.secret` was not protected
shield({ Node: { secret: isAdmin } });
```

After

```ts
guard(schema, { Item: { secret: isAdmin } });
```

Rules on input types were also ignored, so a rule on an input field never ran, and now throw. Put the rule on the field that takes the input instead. To validate the input, see [`inputRule` Removed](#inputrule-removed).

Rules on introspection types (`__Schema`, `__Type`, ...) were also ignored and now throw. To restrict introspection, disable it in your server.

### Logic Rules Need at Least One Rule

`and()` and `chain()` with no rules passed in graphql-shield, so a field guarded by `and(...rulesFromConfig)` became public when the list was empty. `and`, `or`, `chain` and `race` now throw a `ValidationError` when called with no rules. Use `allow` or `deny` to allow or deny everything.

### `not` Denies When the Rule Throws

`not(rule)` denies when the wrapped rule throws. In graphql-shield, a thrown error counted as "no", so `not` turned it into "yes" and let the request through. A rule that returns an error or a string is still a deliberate "no", so `not` turns it into a "yes".

### `fallbackError` Receives Errors Thrown by Rules

When a rule throws, a `fallbackError` function now receives the thrown error as its first argument. graphql-shield caught the error, treated it as a denial and passed `null`, so the function couldn't tell a thrown error from a plain denial. This applies to rules on their own and inside `and`, `or`, `chain`, `race` and `not`. If several rules throw, the function receives the first error. A plain denial still passes `null`.

The request is still denied. If your `fallbackError` function treats any non-`null` first argument as an unexpected error, a rule that throws now goes down that path too.

### `race` Returns the First Error

When every rule in `race` fails, it returns the error from the first rule that returned one. graphql-shield collected results in reverse order, so it returned the error from the last one. `chain` and `race` also list their results in rule order when you call `evaluate` directly.

### Subscriptions Are Checked on Subscribe

A subscription field with a custom `resolve` is also checked when the client subscribes, not only on each event. Rules that read the event payload get the root value (usually `undefined`) as `parent` at that point.

### Rule Cache

- The per-request cache is no longer stored on the context (`ctx._shield`). It is kept per operation run, so a context object reused across requests no longer shares cached results. Code that read or reset `ctx._shield` should be removed
- Each subscription event has its own cache, so a cached result from one event is not reused for the next
- Cache keys include the rule name and key without ambiguity. In graphql-shield, a contextual rule named `a-b` and a rule `a` with key `b` shared one cache entry
- When a `strict` or key-function cache key can't be computed (for example, `object-hash` throws on a Promise, a `WeakMap` or a file upload), the rule runs without the cache instead of denying the request
- A missing context is passed to rules and resolvers as is. graphql-shield replaced it with a new `{}` for every field, so resolvers didn't get what the server passed and caching never applied

### Anonymous Rule Names

Rules without a name get sequential names (`anonymous-rule-1`, `anonymous-rule-2`, ...) instead of random ones, so names are stable between runs.

### Validation Error Messages

Validation errors say `Guard cannot find them in your schema` instead of `Shield cannot find them in your schema`. Update any test or log matching that text.
