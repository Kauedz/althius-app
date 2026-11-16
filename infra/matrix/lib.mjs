// Pedaços puros do `pnpm matrix:setup`, separados para serem testados sem Docker.
import { homedir } from "node:os";
import { join } from "node:path";

/** Uma ponte por mensageiro: o nome do serviço no compose, o banco no Postgres e o repositório do código. */
export const BRIDGES = [
  {
    name: "whatsapp",
    database: "mautrix_whatsapp",
    repository: "https://github.com/mautrix/whatsapp.git",
  },
  {
    name: "linkedin",
    database: "mautrix_linkedin",
    repository: "https://github.com/mautrix/linkedin.git",
  },
];

/** O nome da imagem local de uma ponte, o mesmo que o compose usa. */
export const imageOf = (name) => `althius-mautrix-${name}:local`;

/** O registro onde a mautrix publica a imagem pronta; nem sempre é alcançável, e então se constrói do código. */
export const publishedImageOf = (name) => `dock.mau.fi/mautrix/${name}:latest`;

const slashes = (path) => path.replaceAll("\\", "/");

/**
 * Onde ficam os dados e os segredos do Matrix, fora do repositório: o que a pessoa escolheu em ALTHIUS_MATRIX_DATA;
 * senão a pasta que versões antigas já usavam, se existir (para não abandonar dados); senão uma pasta própria no
 * diretório da pessoa, que existe em qualquer sistema.
 */
export function dataDir(env, exists, home = homedir()) {
  const chosen = env.ALTHIUS_MATRIX_DATA?.trim();
  if (chosen) return slashes(chosen);
  const legacy = "C:/althius-matrix-data";
  if (exists(legacy)) return legacy;
  return slashes(join(home, ".althius", "matrix"));
}

/**
 * Põe as variáveis num texto no formato do .env: troca o valor das que já existem e acrescenta as que faltam, sem
 * mexer no resto. Devolve o texto novo.
 */
export function setEnvLines(text, vars) {
  const lines = text === "" ? [] : text.split("\n");
  const pending = new Map(Object.entries(vars));
  const next = lines.map((line) => {
    const key = /^([A-Z0-9_]+)=/.exec(line)?.[1];
    if (key && pending.has(key)) {
      const value = pending.get(key);
      pending.delete(key);
      return `${key}=${value}`;
    }
    return line;
  });
  if (pending.size > 0) {
    if (next.length > 0 && next.at(-1) !== "") next.push("");
    if (!next.includes("# Matrix local (infra/matrix): WhatsApp e LinkedIn pelas pontes mautrix")) {
      next.push("# Matrix local (infra/matrix): WhatsApp e LinkedIn pelas pontes mautrix");
    }
    for (const [key, value] of pending) next.push(`${key}=${value}`);
    next.push("");
  }
  return next.join("\n");
}

/** As variáveis que o Althius lê para falar com o Matrix. */
export function matrixEnv({ secrets, serverName, bridges, hosts = "loopback" }) {
  // No computador, a API alcança tudo por 127.0.0.1; no servidor, pelo nome do serviço na rede do Docker.
  const onServer = hosts === "service";
  const vars = {
    MATRIX_HOMESERVER_URL: onServer ? "http://synapse:8008" : "http://127.0.0.1:8008",
    MATRIX_SERVER_NAME: serverName,
    MATRIX_AS_TOKEN: secrets.asToken,
    MATRIX_HS_TOKEN: secrets.hsToken,
  };
  for (const { name, port } of bridges) {
    const key = `MATRIX_BRIDGE_${name.toUpperCase()}`;
    vars[`${key}_URL`] = `http://${onServer ? name : "127.0.0.1"}:${port}`;
    vars[`${key}_SECRET`] = secrets.provisioningSecret;
  }
  return vars;
}

/**
 * Ajusta o código da ponte do LinkedIn para aceitar o nome público do perfil (`/in/<slug>`), mandar convites de
 * conexão (`connect:<slug>[:<nota_base64url>]`) e abrir conversas novas sem enviar uma mensagem `"New chat"` antes.
 */
export function patchLinkedinBridgeSource(root, { readFileSync, writeFileSync }) {
  const edit = (rel, from, to) => {
    const file = join(root, rel);
    let text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
    if (text.includes(to)) return false;
    const candidates = Array.isArray(from) ? from : [from];
    const match = candidates.find((candidate) => text.includes(candidate));
    if (!match) {
      throw new Error(`Trecho esperado não encontrado em ${rel}`);
    }
    text = text.replace(match, () => to);
    writeFileSync(file, text, "utf8");
    return true;
  };

  let changed = false;
  changed =
    edit(
      "pkg/linkedingo/blocks.go",
      [
        `\t"net/http"
\t"regexp"
\t"slices"
\t"strings"

\t"github.com/google/uuid"
)

func (c *Client) ResolveProfile(ctx context.Context, identifier string) (URN, error) {
\tif c == nil {
\t\treturn URN{}, ErrClientIsNil
\t}
\tvar response struct {
\t\tElements []struct {
\t\t\tEntityURN URN \`json:"entityUrn"\`
\t\t} \`json:"elements"\`
\t\tStarElements []URN \`json:"*elements"\`
\t}
\t_, err := c.newAuthedRequest(http.MethodGet, "https://www.linkedin.com/voyager/api/identity/dash/profiles").
\t\tWithQueryParam("q", "memberIdentity").
\t\tWithQueryParam("memberIdentity", identifier).
\t\tWithQueryParam("decorationId", "com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-35").
\t\tWithHeader("Accept", "application/json").
\t\tWithHeader("X-Restli-Protocol-Version", "2.0.0").
\t\tWithCSRF().Do(ctx, &response)
\tif err != nil {
\t\treturn URN{}, err
\t}
\tif len(response.Elements) > 0 && response.Elements[0].EntityURN.ID() != "" {
\t\treturn response.Elements[0].EntityURN.AsFsdProfile(), nil
\t}
\tif len(response.StarElements) > 0 && response.StarElements[0].ID() != "" {
\t\treturn response.StarElements[0].AsFsdProfile(), nil
\t}
\treturn URN{}, &ResponseError{StatusCode: http.StatusNotFound}
}

func (c *Client) SendConnectionInvite(ctx context.Context, target URN, note string) error {
\tif c == nil {
\t\treturn ErrClientIsNil
\t}
\tpayload := map[string]any{
\t\t"invitee": map[string]any{
\t\t\t"inviteeUnion": map[string]any{
\t\t\t\t"memberProfile": target.AsFsdProfile().String(),
\t\t\t},
\t\t},
\t}
\tif trimmed := strings.TrimSpace(note); trimmed != "" {
\t\tpayload["customMessage"] = trimmed
\t}
\t_, err := c.newAuthedRequest(
\t\thttp.MethodPost,
\t\t"https://www.linkedin.com/voyager/api/voyagerRelationshipsDashMemberRelationships",
\t).
\t\tWithQueryParam("action", "verifyQuotaAndCreateV2").
\t\tWithQueryParam("decorationId", "com.linkedin.voyager.dash.deco.relationships.InvitationCreationResultWithInvitee-2").
\t\tWithCSRF().
\t\tWithXLIHeaders().
\t\tWithContentType(contentTypeJSONPlaintextUTF8).
\t\tWithHeader("accept", contentTypeJSONLinkedInNormalized).
\t\tWithJSONPayload(payload).
\t\tDo(ctx, nil)
\treturn err
}`,
        `\t"net/http"\n\t"regexp"\n\t"slices"\n\n\t"github.com/google/uuid"\n)`,
      ],
      `\t"net/http"
\t"regexp"
\t"slices"
\t"strings"

\t"github.com/google/uuid"
)

func (c *Client) ResolveProfile(ctx context.Context, identifier string) (URN, error) {
\tif c == nil {
\t\treturn URN{}, ErrClientIsNil
\t}
\tvar response struct {
\t\tElements []struct {
\t\t\tEntityURN URN \`json:"entityUrn"\`
\t\t} \`json:"elements"\`
\t\tStarElements []URN \`json:"*elements"\`
\t}
\t_, err := c.newAuthedRequest(http.MethodGet, "https://www.linkedin.com/voyager/api/identity/dash/profiles").
\t\tWithQueryParam("q", "memberIdentity").
\t\tWithQueryParam("memberIdentity", identifier).
\t\tWithQueryParam("decorationId", "com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-35").
\t\tWithHeader("Accept", "application/json").
\t\tWithHeader("X-Restli-Protocol-Version", "2.0.0").
\t\tWithCSRF().Do(ctx, &response)
\tif err != nil {
\t\treturn URN{}, err
\t}
\tif len(response.Elements) > 0 && response.Elements[0].EntityURN.ID() != "" {
\t\treturn response.Elements[0].EntityURN.AsFsdProfile(), nil
\t}
\tif len(response.StarElements) > 0 && response.StarElements[0].ID() != "" {
\t\treturn response.StarElements[0].AsFsdProfile(), nil
\t}
\treturn URN{}, &ResponseError{StatusCode: http.StatusNotFound}
}

func (c *Client) SendConnectionInvite(ctx context.Context, target URN, note string) error {
\tif c == nil {
\t\treturn ErrClientIsNil
\t}
\tpayload := map[string]any{
\t\t"invitee": map[string]any{
\t\t\t"inviteeUnion": map[string]any{
\t\t\t\t"memberProfile": target.AsFsdProfile().String(),
\t\t\t},
\t\t},
\t}
\tif trimmed := strings.TrimSpace(note); trimmed != "" {
\t\tpayload["customMessage"] = trimmed
\t}
\tresp, err := c.newAuthedRequest(
\t\thttp.MethodPost,
\t\t"https://www.linkedin.com/voyager/api/voyagerRelationshipsDashMemberRelationships",
\t).
\t\tWithQueryParam("action", "verifyQuotaAndCreateV2").
\t\tWithQueryParam("decorationId", "com.linkedin.voyager.dash.deco.relationships.InvitationCreationResultWithInvitee-2").
\t\tWithCSRF().
\t\tWithXLIHeaders().
\t\tWithContentType(contentTypeJSONPlaintextUTF8).
\t\tWithHeader("accept", contentTypeJSONLinkedInNormalized).
\t\tWithJSONPayload(payload).
\t\tDoRaw(ctx)
\tif err != nil {
\t\treturn err
\t}
\tdefer resp.Body.Close()
\tif resp.StatusCode >= 200 && resp.StatusCode < 300 {
\t\treturn nil
\t}
\tbody, _ := io.ReadAll(resp.Body)
\tif strings.Contains(string(body), "CANT_RESEND_YET") {
\t\treturn nil
\t}
\treturn &ResponseError{StatusCode: resp.StatusCode}
}`,
    ) || changed;

  changed =
    edit(
      "pkg/linkedingo/messages.go",
      `\t"net/http"\n\t"net/url"\n\t"strconv"\n\t"time"`,
      `\t"net/http"\n\t"net/url"\n\t"strconv"\n\t"strings"\n\t"time"`,
    ) || changed;

  changed =
    edit(
      "pkg/linkedingo/messages.go",
      `\tpayload := sendMessagePayload{
\t\tMessage: SendMessage{
\t\t\tBody:                body,
\t\t\tRenderContentUnions: renderContent,
\t\t\tConversationURN:     &conversationURN,
\t\t\tOriginToken:         transactionID,
\t\t},
\t\tMailboxURN: c.userEntityURN.WithPrefix("urn", "li", "fsd_profile"),
\t\tTrackingID: random.String(16),
\t}`,
      `\tpayload := sendMessagePayload{
\t\tMessage: SendMessage{
\t\t\tBody:                body,
\t\t\tRenderContentUnions: renderContent,
\t\t\tOriginToken:         transactionID,
\t\t},
\t\tMailboxURN: c.userEntityURN.WithPrefix("urn", "li", "fsd_profile"),
\t\tTrackingID: random.String(16),
\t}
\tif strings.HasPrefix(conversationURN.String(), "urn:li:fsd_profile:") {
\t\tpayload.HostRecipientURNs = []URN{conversationURN.AsFsdProfile()}
\t} else {
\t\tpayload.Message.ConversationURN = &conversationURN
\t}`,
    ) || changed;

  changed =
    edit(
      "pkg/connector/errors.go",
      `\tcase statusCode == http.StatusForbidden, statusCode == statusLinkedInBlocked:
\t\tmapped = bridgev2.RespError(mautrix.MForbidden.WithMessage("LinkedIn denied the request"))
\tcase statusCode >= 400 && statusCode < 500:`,
      `\tcase statusCode == http.StatusForbidden, statusCode == statusLinkedInBlocked:
\t\tmapped = bridgev2.RespError(mautrix.MForbidden.WithMessage("LinkedIn denied the request"))
\tcase statusCode == http.StatusNotFound:
\t\tmapped = bridgev2.RespError(mautrix.MNotFound.WithMessage("LinkedIn profile not found"))
\tcase statusCode >= 400 && statusCode < 500:`,
    ) || changed;

  changed =
    edit(
      "pkg/connector/startchat.go",
      `import (
\t"context"
\t"errors"
\t"fmt"
\t"net/http"
\t"strings"

\t"github.com/rs/zerolog"
\t"go.mau.fi/util/ptr"
\t"maunium.net/go/mautrix/bridgev2"
\t"maunium.net/go/mautrix/bridgev2/database"
\t"maunium.net/go/mautrix/bridgev2/networkid"
\t"maunium.net/go/mautrix/event"

\t"go.mau.fi/mautrix-linkedin/pkg/linkedingo"
)

var (
\t_ bridgev2.GhostDMCreatingNetworkAPI   = (*LinkedInClient)(nil)
\t_ bridgev2.GroupCreatingNetworkAPI     = (*LinkedInClient)(nil)
\t_ bridgev2.IdentifierValidatingNetwork = (*LinkedInConnector)(nil)
\t_ bridgev2.UserSearchingNetworkAPI     = (*LinkedInClient)(nil)
)

var ErrSearchRejected = bridgev2.RespError{
\tErrCode:    "FI.MAU.LINKEDIN.SEARCH_REJECTED",
\tErr:        "LinkedIn rejected the search request",
\tStatusCode: http.StatusBadRequest,
}

func (l *LinkedInConnector) ValidateUserID(uid networkid.UserID) bool {
\tid := string(uid)
\treturn strings.HasPrefix(id, "ACoAA") && len(id) == 39
}

func (l *LinkedInClient) ResolveIdentifier(ctx context.Context, identifier string, createChat bool) (*bridgev2.ResolveIdentifierResponse, error) {
\tid := networkid.UserID(identifier)
\tif !l.main.ValidateUserID(id) {
\t\treturn nil, fmt.Errorf("invalid identifier: %s", identifier)
\t}
\tghost, err := l.main.Bridge.GetGhostByID(ctx, id)
\tif err != nil {
\t\treturn nil, err
\t}
\tvar chat *bridgev2.CreateChatResponse
\tif createChat {
\t\tportal, _ := ghost.Bridge.GetDMPortal(ctx, l.userLogin.ID, id)
\t\tif portal != nil {
\t\t\tchat = &bridgev2.CreateChatResponse{
\t\t\t\tPortalKey: portal.PortalKey,
\t\t\t}
\t\t} else {
\t\t\tchatInfo := &bridgev2.ChatInfo{
\t\t\t\tType: ptr.Ptr(database.RoomTypeDM),
\t\t\t\tMembers: &bridgev2.ChatMemberList{
\t\t\t\t\tMemberMap: map[networkid.UserID]bridgev2.ChatMember{},
\t\t\t\t},
\t\t\t}
\t\t\tparticipants := []networkid.UserID{
\t\t\t\tnetworkid.UserID(identifier),
\t\t\t}
\t\t\tvar err error
\t\t\tchat, err = l.createChat(ctx, chatInfo, participants)
\t\t\tif err != nil {
\t\t\t\treturn nil, wrapLinkedInRespError(fmt.Errorf("failed to create dm chat: %w", err))
\t\t\t}
\t\t}
\t}
\treturn &bridgev2.ResolveIdentifierResponse{
\t\tUserID: id,
\t\tGhost:  ghost,
\t\tChat:   chat,
\t}, nil
}`,
      `import (
\t"context"
\t"encoding/base64"
\t"errors"
\t"fmt"
\t"net/http"
\t"strings"

\t"github.com/rs/zerolog"
\t"go.mau.fi/util/ptr"
\t"maunium.net/go/mautrix"
\t"maunium.net/go/mautrix/bridgev2"
\t"maunium.net/go/mautrix/bridgev2/database"
\t"maunium.net/go/mautrix/bridgev2/networkid"
\t"maunium.net/go/mautrix/event"

\t"go.mau.fi/mautrix-linkedin/pkg/linkedingo"
)

var (
\t_ bridgev2.GhostDMCreatingNetworkAPI   = (*LinkedInClient)(nil)
\t_ bridgev2.GroupCreatingNetworkAPI     = (*LinkedInClient)(nil)
\t_ bridgev2.IdentifierValidatingNetwork = (*LinkedInConnector)(nil)
\t_ bridgev2.UserSearchingNetworkAPI     = (*LinkedInClient)(nil)
)

var ErrSearchRejected = bridgev2.RespError{
\tErrCode:    "FI.MAU.LINKEDIN.SEARCH_REJECTED",
\tErr:        "LinkedIn rejected the search request",
\tStatusCode: http.StatusBadRequest,
}

func (l *LinkedInConnector) ValidateUserID(uid networkid.UserID) bool {
\tid := string(uid)
\treturn strings.HasPrefix(id, "ACoAA") && len(id) == 39
}

func (l *LinkedInClient) resolveUserID(ctx context.Context, identifier string) (networkid.UserID, error) {
\tidentifier = strings.TrimSpace(identifier)
\tid := networkid.UserID(identifier)
\tif l.main.ValidateUserID(id) {
\t\treturn id, nil
\t}
\turn, err := l.client.ResolveProfile(ctx, identifier)
\tif err != nil {
\t\treturn "", wrapLinkedInRespError(fmt.Errorf("failed to resolve profile %s: %w", identifier, err))
\t}
\tresolved := networkid.UserID(urn.ID())
\tif !l.main.ValidateUserID(resolved) {
\t\treturn "", bridgev2.RespError(mautrix.MNotFound.WithMessage("Invalid LinkedIn profile identifier"))
\t}
\treturn resolved, nil
}

func (l *LinkedInClient) dmChatInfo(otherUserID networkid.UserID) *bridgev2.ChatInfo {
\totherSender := l.makeSender(linkedingo.MessagingParticipant{
\t\tEntityURN: linkedingo.NewURN(otherUserID).AsFsdProfile(),
\t})
\tselfSender := l.makeSender(linkedingo.MessagingParticipant{
\t\tEntityURN: linkedingo.NewURN(l.userID).AsFsdProfile(),
\t})
\tselfPL := moderatorPL
\totherPL := 0
\treturn &bridgev2.ChatInfo{
\t\tType: ptr.Ptr(database.RoomTypeDM),
\t\tMembers: &bridgev2.ChatMemberList{
\t\t\tIsFull: true,
\t\t\tMemberMap: map[networkid.UserID]bridgev2.ChatMember{
\t\t\t\totherSender.Sender: {
\t\t\t\t\tEventSender: otherSender,
\t\t\t\t\tMembership:  event.MembershipJoin,
\t\t\t\t\tPowerLevel:  &otherPL,
\t\t\t\t},
\t\t\t\tselfSender.Sender: {
\t\t\t\t\tEventSender: selfSender,
\t\t\t\t\tMembership:  event.MembershipJoin,
\t\t\t\t\tPowerLevel:  &selfPL,
\t\t\t\t},
\t\t\t},
\t\t},
\t}
}

func (l *LinkedInClient) ResolveIdentifier(ctx context.Context, identifier string, createChat bool) (*bridgev2.ResolveIdentifierResponse, error) {
\tif !l.IsLoggedIn() {
\t\treturn nil, wrapLinkedInRespError(linkedingo.ErrClientIsNil)
\t}
\tif rest, ok := strings.CutPrefix(identifier, "connect:"); ok {
\t\ttarget, noteB64, hasNote := strings.Cut(rest, ":")
\t\tvar note string
\t\tif hasNote && noteB64 != "" {
\t\t\tdecoded, err := base64.RawURLEncoding.DecodeString(noteB64)
\t\t\tif err != nil {
\t\t\t\treturn nil, bridgev2.RespError(mautrix.MBadJSON.WithMessage("Invalid connection note encoding"))
\t\t\t}
\t\t\tnote = string(decoded)
\t\t}
\t\tid, err := l.resolveUserID(ctx, target)
\t\tif err != nil {
\t\t\treturn nil, err
\t\t}
\t\tif err := l.client.SendConnectionInvite(ctx, linkedingo.NewURN(id).AsFsdProfile(), note); err != nil {
\t\t\treturn nil, wrapLinkedInRespError(fmt.Errorf("failed to send connection invite: %w", err))
\t\t}
\t\tghost, err := l.main.Bridge.GetGhostByID(ctx, id)
\t\tif err != nil {
\t\t\treturn nil, err
\t\t}
\t\treturn &bridgev2.ResolveIdentifierResponse{
\t\t\tUserID: id,
\t\t\tGhost:  ghost,
\t\t}, nil
\t}
\tid, err := l.resolveUserID(ctx, identifier)
\tif err != nil {
\t\treturn nil, err
\t}
\tghost, err := l.main.Bridge.GetGhostByID(ctx, id)
\tif err != nil {
\t\treturn nil, err
\t}
\tvar chat *bridgev2.CreateChatResponse
\tif createChat {
\t\tportal, _ := ghost.Bridge.GetDMPortal(ctx, l.userLogin.ID, id)
\t\tif portal != nil {
\t\t\tchat = &bridgev2.CreateChatResponse{
\t\t\t\tPortalKey:  portal.PortalKey,
\t\t\t\tPortalInfo: l.dmChatInfo(id),
\t\t\t}
\t\t} else {
\t\t\tchat = &bridgev2.CreateChatResponse{
\t\t\t\tPortalKey: networkid.PortalKey{
\t\t\t\t\tID:       networkid.PortalID(linkedingo.NewURN(id).AsFsdProfile().String()),
\t\t\t\t\tReceiver: l.userLogin.ID,
\t\t\t\t},
\t\t\t\tPortalInfo: l.dmChatInfo(id),
\t\t\t}
\t\t}
\t}
\treturn &bridgev2.ResolveIdentifierResponse{
\t\tUserID: id,
\t\tGhost:  ghost,
\t\tChat:   chat,
\t}, nil
}`,
    ) || changed;

  return changed;
}
