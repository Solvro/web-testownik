import type { WrappedData } from "@testownik/core/wrapped/types";

import { BaseApiService } from "./base-api.service";

/**
 * Service for the Testownik Wrapped end-of-semester summary.
 */
export class WrappedService extends BaseApiService {
  /** The current user's Wrapped report for a term. */
  async getWrapped(term: string): Promise<WrappedData> {
    const response = await this.get<WrappedData>("wrapped/", { term });
    return response.data;
  }

  /** The platform-wide (global) Wrapped for a term. */
  async getGlobalWrapped(term: string): Promise<WrappedData> {
    const response = await this.get<WrappedData>("wrapped/global/", { term });
    return response.data;
  }
}
