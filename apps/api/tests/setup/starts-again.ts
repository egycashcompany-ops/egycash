/** How many ports an in-memory MongoDB is offered before its spec is told. */
export const MONGO_STARTS = 3;

const PORT_TAKEN = /port "?\d+"? already in use/i;

/** `start`, asked again when — and only when — another process took the port first. */
export const startsAgain =
  <Options, Server>(start: (options?: Options) => Promise<Server>, times: number) =>
  async (options?: Options): Promise<Server> => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await start(options);
      } catch (error) {
        if (attempt >= times || !PORT_TAKEN.test(String(error))) throw error;
      }
    }
  };
