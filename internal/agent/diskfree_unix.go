// SPDX-License-Identifier: AGPL-3.0-only

package agent

import "syscall"

// statfsFree returns the bytes available to unprivileged writers on the
// file system holding dir.
func statfsFree(dir string) (uint64, error) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(dir, &st); err != nil {
		return 0, err
	}
	return uint64(st.Bavail) * uint64(st.Bsize), nil
}

// statfsUsage returns the used and total bytes of the file system holding dir,
// as df counts them: total is what is used plus what is available to
// unprivileged writers.
func statfsUsage(dir string) (used, total uint64, err error) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(dir, &st); err != nil {
		return 0, 0, err
	}
	size := uint64(st.Bsize)
	used = (uint64(st.Blocks) - uint64(st.Bfree)) * size
	return used, used + uint64(st.Bavail)*size, nil
}
