const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const describe = (error) =>
  JSON.stringify(error?.body ?? error?.errors ?? "") +
  String(error?.message ?? "");

const isThrottled = (error) => /throttled/i.test(describe(error));
const isTemporary = (error) =>
  /ECONNRESET|ETIMEDOUT|fetch failed|socket hang up|\b50[0234]\b|internal_server_error/i.test(
    describe(error),
  );

// Wraps Shopify's GraphQL client: returns the data directly, slows down before
// hitting the store's API limit, and retries when Shopify asks us to wait.
export function createGql(admin, { wait = sleep } = {}) {
  return async function gql(query, variables = {}) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await admin.graphql(query, { variables });
        const body = await response.json();
        if (body.errors) {
          throw Object.assign(new Error("Shopify rejected the request"), {
            errors: body.errors,
          });
        }
        const limit = body.extensions?.cost?.throttleStatus;
        const reserve = Math.min(400, (limit?.maximumAvailable ?? 0) * 0.25);
        if (limit && limit.currentlyAvailable < reserve) {
          await wait(
            ((reserve - limit.currentlyAvailable) / limit.restoreRate) * 1000,
          );
        }
        return body.data;
      } catch (error) {
        // Shopify's library throws Response objects to redirect or sign in again.
        if (error instanceof Response) throw error;
        if (isThrottled(error) && attempt < 10) await wait(1000 * attempt);
        else if (isTemporary(error) && attempt < 4) await wait(1500 * attempt);
        else throw error;
      }
    }
  };
}
