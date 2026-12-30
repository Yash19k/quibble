// Checks everything deploy.mjs puts on the `sam` command line. On Windows that line runs through cmd.exe unquoted,
// where & | ^ % < > would be interpreted: the stack could silently get a different secret from the one that names the
// flag images. Only characters that mean the same in every shell are let through.
const PARAM = /^[A-Za-z][A-Za-z0-9]*=[\w.:/@+-]*$/;
const STACK_NAME = /^[A-Za-z][A-Za-z0-9-]{0,127}$/; // CloudFormation's own rule
const REGION = /^[a-z0-9-]+$/;
const SECRET = /^[\w.:/@+=-]{32,}$/; // the template needs 32 characters; hex, base64 and base64url all fit

/** What is wrong with the inputs, or null. Never includes the secret itself. */
export function deployInputError({ stack, region, secret, params = [] }) {
  const bad = params.find((p) => !PARAM.test(p));
  if (bad !== undefined) return `Unexpected argument "${bad}". Pass template parameters as Name=value, e.g. LateGraceMs=5000`;
  if (!STACK_NAME.test(stack)) return `QUIBBLE_STACK "${stack}" is not a valid stack name (letters, digits and dashes, starting with a letter).`;
  if (region && !REGION.test(region)) return `AWS_REGION "${region}" is not a valid region, e.g. eu-west-1.`;
  if (!SECRET.test(secret)) return 'The JWT secret must be at least 32 characters, using only letters, digits and _ . : / @ + = -';
  return null;
}
