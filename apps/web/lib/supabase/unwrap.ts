// supabase-js RESOLVES on a failed query ({ data: null, error }). `data ?? []` would turn a
// broken read into an empty page. unwrap throws instead, so the error boundary and Sentry see it.
export function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
    if (result.error) throw new Error(result.error.message);
    if (result.data === null) throw new Error("Query returned no data");
    return result.data;
}
