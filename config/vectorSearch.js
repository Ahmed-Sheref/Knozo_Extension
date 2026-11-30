export const VECTOR_INDEX = "content_embedding_index";

export const VECTOR_PATH = "semanticText";

export const VECTOR_MODEL = "voyage-4";

export const VECTOR_MIN_SCORE = 0.35;

export const vectorSearchEnabled = () => process.env.ATLAS_AUTOMATED_EMBEDDING_ENABLED === "true";

export const vectorIndexDefinition = () =>
{
    return {
        fields: [
        {
            type: "autoEmbed",
            modality: "text",
            path: VECTOR_PATH,
            model: VECTOR_MODEL
        }, { type: "filter", path: "userId" }]
    };
};
