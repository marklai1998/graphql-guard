import { GraphQLError } from 'graphql';

export const defaultFallbackError = new GraphQLError('Not Authorised!', {
  extensions: { code: 'FORBIDDEN' },
});
