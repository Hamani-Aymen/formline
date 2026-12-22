import { BaseRouteReuseStrategy, type ActivatedRouteSnapshot } from "@angular/router";

/**
 * The default strategy keeps a component alive when only a route parameter changes. The pages here
 * read `:id` and `:slug` once when they are created, so a kept component would go on showing and
 * saving the previous form. A different parameter value now builds a fresh component.
 */
export class ParamAwareReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(future, current) && sameParams(future.params, current.params);
  }
}

function sameParams(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}
