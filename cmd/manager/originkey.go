// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
)

// runBackupOriginKey implements `manager backup-origin-key`: it prints the
// origin key (ADR 0033) of a recovery key, for the "origin_key" field of the
// backend config. The recovery key is read from a file and not printed.
func runBackupOriginKey(args []string, stdout, stderr io.Writer) error {
	fs := flag.NewFlagSet("backup-origin-key", flag.ContinueOnError)
	fs.SetOutput(stderr)
	keyFile := fs.String("recovery-key-file", "", "file with the backup recovery key (required; never pass the key itself)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *keyFile == "" {
		return errors.New("backup-origin-key needs -recovery-key-file")
	}
	text, err := os.ReadFile(*keyFile)
	if err != nil {
		return fmt.Errorf("recovery key file: %w", err)
	}
	key, err := backup.ParseRecoveryKey(strings.TrimSpace(string(text)))
	if err != nil {
		return fmt.Errorf("recovery key file: %w", err)
	}
	origin, err := key.OriginKey()
	if err != nil {
		return err
	}
	_, err = fmt.Fprintln(stdout, origin.String())
	return err
}
