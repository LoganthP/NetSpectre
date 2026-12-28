package transport

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/netspectre/agent/telemetry"
)

const maxBacklog = 20

// Client manages authenticated telemetry submission, bounded buffering, and heartbeats.
type Client struct {
	serverURL  string
	agentID    string
	token      string
	httpClient *http.Client
	mu         sync.Mutex
	backlog    []telemetry.Batch
}

func NewClient(serverURL, agentID, token string) *Client {
	return &Client{
		serverURL: strings.TrimRight(serverURL, "/"),
		agentID:   agentID,
		token:     token,
		httpClient: &http.Client{
			Timeout: 12 * time.Second,
		},
	}
}

func (c *Client) SetCredentials(agentID, token string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.agentID = agentID
	c.token = token
}

func (c *Client) BacklogLen() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.backlog)
}

func (c *Client) Enroll(ctx context.Context, req telemetry.EnrollRequest) (telemetry.EnrollResponse, error) {
	var out telemetry.EnrollResponse
	body, err := json.Marshal(req)
	if err != nil {
		return out, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.serverURL+"/api/v1/agents/enroll", bytes.NewReader(body))
	if err != nil {
		return out, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return out, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return out, fmt.Errorf("enroll failed (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return out, err
	}
	c.SetCredentials(out.AgentID, out.AgentToken)
	return out, nil
}

func (c *Client) SendBatch(ctx context.Context, batch telemetry.Batch) error {
	// Flush backlog first (FIFO) if any.
	c.mu.Lock()
	pending := make([]telemetry.Batch, 0, len(c.backlog)+1)
	pending = append(pending, c.backlog...)
	pending = append(pending, batch)
	c.backlog = nil
	c.mu.Unlock()

	for i, b := range pending {
		if err := c.postJSON(ctx, "/api/v1/ingest/batch", b, nil); err != nil {
			// Retain remaining batches up to bounded maxBacklog (drop oldest).
			rem := pending[i:]
			if len(rem) > maxBacklog {
				rem = rem[len(rem)-maxBacklog:]
			}
			c.mu.Lock()
			c.backlog = append([]telemetry.Batch(nil), rem...)
			c.mu.Unlock()
			return err
		}
	}
	return nil
}

func (c *Client) Heartbeat(ctx context.Context, req telemetry.HeartbeatRequest) (telemetry.HeartbeatResponse, error) {
	var out telemetry.HeartbeatResponse
	path := fmt.Sprintf("/api/v1/agents/%s/heartbeat", c.agentID)
	err := c.postJSON(ctx, path, req, &out)
	return out, err
}

func (c *Client) postJSON(ctx context.Context, path string, payload any, out any) error {
	c.mu.Lock()
	agentID := c.agentID
	token := c.token
	c.mu.Unlock()

	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.serverURL+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if token != "" {
		httpReq.Header.Set("Authorization", "Bearer "+token)
	}
	if agentID != "" {
		httpReq.Header.Set("X-Agent-Id", agentID)
	}
	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return fmt.Errorf("%s failed (%d): %s", path, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	if out != nil {
		return json.NewDecoder(resp.Body).Decode(out)
	}
	return nil
}
