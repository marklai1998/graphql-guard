import { GraphQLError, type GraphQLSchema } from 'graphql';
import { defaultFallbackError } from './constants/index.js';
import { allow } from './constructors.js';
import { applyRulesToSchema } from './generator.js';
import type { Options, Rules } from './types/index.js';
import { validateRuleTree } from './validation.js';

export const guard = (
  schema: GraphQLSchema,
  ruleTree: Rules,
  options: Options = {},
): GraphQLSchema => {
  validateRuleTree(ruleTree, options.fallbackRule);

  return applyRulesToSchema(schema, ruleTree, {
    debug: options.debug ?? false,
    suppressResolverError: options.suppressResolverError ?? false,
    fallbackRule: options.fallbackRule ?? allow,
    // `null` is kept: it resolves denied fields to null instead of an error.
    fallbackError:
      typeof options.fallbackError === 'string'
        ? new GraphQLError(options.fallbackError, {
            extensions: { code: 'FORBIDDEN' },
          })
        : options.fallbackError === undefined
          ? defaultFallbackError
          : options.fallbackError,
    hashFunction: options.hashFunction,
  });
};
