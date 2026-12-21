// Presentation only. Server must independently authorize and moderate publication.
export function reviewControls(article, stage) {
  const status=article?.generationStatus || {};
  const draft=article?.status === "draft";
  const textReady=status.article === "complete" && typeof article?.title === "string" && article.title.trim().length>0;
  const imageReady=status.images === "complete" && Array.isArray(article?.imageOptions) && article.imageOptions.some(option=>typeof option?.url==="string" && option.url.length>0);
  const canContinue=draft && textReady;
  let message="Generating article text…";
  if (status.article === "error") message="Article generation failed. Check the status panel.";
  else if (textReady) message=imageReady ? "Article and images are ready." : status.images === "error" ? "Article ready; image generation needs attention." : "Article ready. Images are generating in the background.";
  if (article && !draft) message="This article is not an editable draft.";
  return {canContinue,canPublish:canContinue && stage==="image" && imageReady,canReroll:draft && stage==="image" && (imageReady || status.images==="error"),message};
}
