import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createReferenceServer } from './tools.mjs';

await createReferenceServer().connect(new StdioServerTransport());
