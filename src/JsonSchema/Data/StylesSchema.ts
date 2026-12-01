export const StylesSchema = {
  $schema: "http://json-schema.org/draft-07/schema#",
  type: "object",
  properties: {
    lineHeight: {
      type: "number",
      exclusiveMinimum: 0,
    },
    fontSize: {
      type: "number",
      exclusiveMinimum: 0,
    },
    tailFontSize: {
      type: "number",
      exclusiveMinimum: 0,
    },
    fontFamily: {
      type: "string",
    },
  },
};
