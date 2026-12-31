import { buildCatalogMenu } from './catalog-menu-core.js';

async function storefrontClient() {
  // eslint-disable-next-line import/no-unresolved
  const { CS_FETCH_GRAPHQL } = await import('../../scripts/commerce.js');
  return {
    fetchGraphQl: (query, options) => CS_FETCH_GRAPHQL.fetchGraphQl(query, options),
  };
}

export default async function decorate(block, deps) {
  const client = deps || await storefrontClient();
  await buildCatalogMenu(block, client.fetchGraphQl, client.logger);
}
